import pLimit from "p-limit";
import { q, q1 } from "../lib/db";
import { classifyBatch, generateFitPrompts, type Classification } from "../lib/llm";
import { cleanCompanyName, cleanFirstName, postFitEmailCheck } from "../lib/rules";
import { saveStats } from "../lib/stats";

export type Stage = "import" | "clean" | "prompts" | "company_fit" | "title_fit" | "post_checks" | "done";

export interface JobCtx {
  id: string;
  workerId: string;
  /** false once the campaign was paused / re-queued / lost its lease → stop at the next batch boundary */
  shouldContinue: () => boolean;
  log: (msg: string) => void;
}

const COMPANY_BATCH = Number(process.env.COMPANY_BATCH_SIZE ?? 25);
const TITLE_BATCH = Number(process.env.TITLE_BATCH_SIZE ?? 50);
const POST_CHECK_CHUNK = 2000;
const MAX_ATTEMPTS = 3;
const concurrency = () => Math.max(1, Number(process.env.WORKER_CONCURRENCY ?? 5));

class Stopped extends Error {}

async function setStage(ctx: JobCtx, stage: Stage) {
  await q(`UPDATE campaigns SET stage = $3, updated_at = now() WHERE id = $1 AND locked_by = $2`, [
    ctx.id,
    ctx.workerId,
    stage,
  ]);
  ctx.log(`stage -> ${stage}`);
}

function checkpoint(ctx: JobCtx) {
  if (!ctx.shouldContinue()) throw new Stopped();
}

// ---------------------------------------------------------------------------
// Stage 2: preprocessing (blank / malformed / duplicate emails) — pure set-based SQL
// ---------------------------------------------------------------------------
export async function stageClean(ctx: JobCtx) {
  const id = ctx.id;
  await q(
    `UPDATE leads SET drop_reason = 'blank_email'
     WHERE campaign_id = $1 AND drop_reason IS NULL AND coalesce(email_norm, '') = ''`,
    [id],
  );
  await q(
    `UPDATE leads SET drop_reason = 'malformed_email'
     WHERE campaign_id = $1 AND drop_reason IS NULL AND NOT email_valid`,
    [id],
  );
  // keep the first occurrence of each email, drop later ones
  await q(
    `WITH ranked AS (
       SELECT id, row_number() OVER (PARTITION BY email_norm ORDER BY row_num) AS rn
       FROM leads WHERE campaign_id = $1 AND drop_reason IS NULL)
     UPDATE leads l SET drop_reason = 'duplicate_email'
     FROM ranked r WHERE l.id = r.id AND r.rn > 1`,
    [id],
  );
  // one row per unique company among surviving leads (first lead's data is representative)
  await q(
    `INSERT INTO companies (campaign_id, key, name, domain, data, lead_count)
     SELECT DISTINCT ON (company_key) $1, company_key, company_name, company_domain, raw,
            count(*) OVER (PARTITION BY company_key)
     FROM leads WHERE campaign_id = $1 AND drop_reason IS NULL
     ORDER BY company_key, row_num
     ON CONFLICT (campaign_id, key) DO NOTHING`,
    [id],
  );
  await saveStats(id);
}

// ---------------------------------------------------------------------------
// Stage 3: prompt generation. Returns false if we must stop for prompt review.
// ---------------------------------------------------------------------------
export async function stagePrompts(ctx: JobCtx): Promise<boolean> {
  const c = await q1(`SELECT icp_text, company_prompt, title_prompt, auto_start FROM campaigns WHERE id = $1`, [ctx.id]);
  if (!c.company_prompt || !c.title_prompt) {
    ctx.log("generating prompts from ICP");
    const p = await generateFitPrompts(c.icp_text ?? "");
    await q(
      `UPDATE campaigns SET company_prompt = coalesce(company_prompt, $2), title_prompt = coalesce(title_prompt, $3),
              prompts_generated_at = now(), updated_at = now() WHERE id = $1`,
      [ctx.id, p.companyPrompt, p.titlePrompt],
    );
  }
  return Boolean(c.auto_start);
}

// ---------------------------------------------------------------------------
// Shared batch-classification loop (company + title stages)
// ---------------------------------------------------------------------------
async function classifyPending(
  ctx: JobCtx,
  kind: "company" | "title",
  prompt: string,
  table: "companies" | "titles",
  batchSize: number,
  toItem: (row: any) => Record<string, unknown>,
) {
  const limit = pLimit(concurrency());
  for (;;) {
    checkpoint(ctx);
    const rows = await q(
      `SELECT * FROM ${table} WHERE campaign_id = $1 AND fit IS NULL ORDER BY key LIMIT $2`,
      [ctx.id, batchSize * concurrency()],
    );
    if (!rows.length) return;
    const batches: any[][] = [];
    for (let i = 0; i < rows.length; i += batchSize) batches.push(rows.slice(i, i + batchSize));

    await Promise.all(
      batches.map((batch) =>
        limit(async () => {
          const items = batch.map((r, i) => ({ id: String(i + 1), ...toItem(r) }));
          const results: Classification[] = await classifyBatch(kind, prompt, items);
          const byId = new Map(results.map((r) => [r.id, r]));
          const keys: string[] = [];
          const fits: string[] = [];
          const reasons: string[] = [];
          const missing: string[] = [];
          batch.forEach((r, i) => {
            const res = byId.get(String(i + 1));
            if (res) {
              keys.push(r.key);
              fits.push(res.fit);
              reasons.push(res.reason);
            } else missing.push(r.key);
          });
          if (keys.length) {
            await q(
              `UPDATE ${table} t SET fit = u.fit, reason = u.reason
               FROM unnest($2::text[], $3::text[], $4::text[]) AS u(key, fit, reason)
               WHERE t.campaign_id = $1 AND t.key = u.key`,
              [ctx.id, keys, fits, reasons],
            );
          }
          if (missing.length) {
            // model skipped some ids: retry them in a later round, give up after MAX_ATTEMPTS
            await q(
              `UPDATE ${table} SET attempts = attempts + 1,
                      fit = CASE WHEN attempts + 1 >= $3 THEN 'no_fit' END,
                      reason = CASE WHEN attempts + 1 >= $3 THEN 'Not classified: model returned no result' END
               WHERE campaign_id = $1 AND key = ANY($2::text[])`,
              [ctx.id, missing, MAX_ATTEMPTS],
            );
          }
        }),
      ),
    );
    ctx.log(`${kind}: classified ${rows.length}`);
  }
}

const NOISE_KEY = /linkedin|twitter|\(x\)|facebook|instagram|phone|ai ark|last updated|id$|for emails|followers/i;

/** Company facts sent to the LLM: every non-empty "Company …" column (minus noise) + lead country. */
export function companyFacts(row: { name: string; domain: string; data: Record<string, unknown> }) {
  const facts: Record<string, string> = { name: row.name ?? "", domain: row.domain ?? "" };
  const data = row.data ?? {};
  for (const [rawKey, v] of Object.entries(data)) {
    const k = rawKey.replace(/^﻿/, "").trim();
    if (!/^company\b/i.test(k) || NOISE_KEY.test(k)) continue;
    const val = String(v ?? "").trim();
    if (!val) continue;
    const key = k.replace(/^company\s+/i, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
    if (key === "name" || key === "website") continue;
    facts[key] = val.length > 400 ? val.slice(0, 400) + "…" : val;
  }
  if (!facts.country && data["Country"]) facts.country = String(data["Country"]);
  return facts;
}

// ---------------------------------------------------------------------------
// Stage 5: company fit (one LLM decision per unique company)
// ---------------------------------------------------------------------------
export async function stageCompanyFit(ctx: JobCtx) {
  const c = await q1(`SELECT company_prompt FROM campaigns WHERE id = $1`, [ctx.id]);
  await classifyPending(ctx, "company", c.company_prompt, "companies", COMPANY_BATCH, companyFacts);
  checkpoint(ctx);
  await q(
    `UPDATE leads l SET company_fit = c.fit,
            drop_reason = CASE WHEN c.fit = 'no_fit' THEN 'company_no_fit' ELSE NULL END
     FROM companies c
     WHERE l.campaign_id = $1 AND c.campaign_id = $1 AND c.key = l.company_key
       AND l.drop_reason IS NULL AND l.company_fit IS NULL`,
    [ctx.id],
  );
  await saveStats(ctx.id);
}

// ---------------------------------------------------------------------------
// Stage 6: title fit (only leads whose company is a fit; one decision per unique title)
// ---------------------------------------------------------------------------
export async function stageTitleFit(ctx: JobCtx) {
  await q(
    `INSERT INTO titles (campaign_id, key, title, lead_count)
     SELECT $1, title_key, min(title), count(*)
     FROM leads WHERE campaign_id = $1 AND drop_reason IS NULL AND company_fit = 'fit'
     GROUP BY title_key
     ON CONFLICT (campaign_id, key) DO NOTHING`,
    [ctx.id],
  );
  await q(
    `UPDATE titles SET fit = 'no_fit', reason = 'No job title'
     WHERE campaign_id = $1 AND key = '' AND fit IS NULL`,
    [ctx.id],
  );
  const c = await q1(`SELECT title_prompt FROM campaigns WHERE id = $1`, [ctx.id]);
  await classifyPending(ctx, "title", c.title_prompt, "titles", TITLE_BATCH, (r) => ({ title: r.title }));
  checkpoint(ctx);
  await q(
    `UPDATE leads l SET title_fit = t.fit,
            drop_reason = CASE WHEN t.fit = 'no_fit' THEN 'title_no_fit' ELSE NULL END
     FROM titles t
     WHERE l.campaign_id = $1 AND t.campaign_id = $1 AND t.key = l.title_key
       AND l.drop_reason IS NULL AND l.company_fit = 'fit' AND l.title_fit IS NULL`,
    [ctx.id],
  );
  await saveStats(ctx.id);
}

// ---------------------------------------------------------------------------
// Stage 7: post-fit data checks + name cleaning, in resumable chunks
// ---------------------------------------------------------------------------
export async function stagePostChecks(ctx: JobCtx) {
  for (;;) {
    checkpoint(ctx);
    const rows = await q(
      `SELECT id, email_norm, company_domain, company_name, first_name FROM leads
       WHERE campaign_id = $1 AND drop_reason IS NULL AND title_fit = 'fit' AND NOT post_checked
       ORDER BY id LIMIT $2`,
      [ctx.id, POST_CHECK_CHUNK],
    );
    if (!rows.length) break;
    const ids: string[] = [];
    const reasons: (string | null)[] = [];
    const firsts: string[] = [];
    const comps: string[] = [];
    for (const r of rows) {
      const check = postFitEmailCheck(r.email_norm, r.company_domain ?? "", r.company_name ?? "");
      ids.push(String(r.id));
      reasons.push(check.ok ? null : check.reason);
      firsts.push(cleanFirstName(r.first_name));
      comps.push(cleanCompanyName(r.company_name));
    }
    await q(
      `UPDATE leads l SET post_checked = true, drop_reason = u.reason, qualified = (u.reason IS NULL),
              clean_first_name = u.fn, clean_company_name = u.cn
       FROM unnest($2::bigint[], $3::text[], $4::text[], $5::text[]) AS u(id, reason, fn, cn)
       WHERE l.campaign_id = $1 AND l.id = u.id`,
      [ctx.id, ids, reasons, firsts, comps],
    );
    await saveStats(ctx.id);
  }
}

// ---------------------------------------------------------------------------
// Orchestration
// ---------------------------------------------------------------------------
export async function runPipeline(ctx: JobCtx): Promise<"completed" | "awaiting_review" | "stopped"> {
  try {
    let { stage } = (await q1(`SELECT stage FROM campaigns WHERE id = $1`, [ctx.id])) as { stage: Stage };
    if (stage === "import") stage = "clean";

    if (stage === "clean") {
      await stageClean(ctx);
      await setStage(ctx, (stage = "prompts"));
    }
    if (stage === "prompts") {
      checkpoint(ctx);
      const autoStart = await stagePrompts(ctx);
      if (!autoStart) {
        await q(
          `UPDATE campaigns SET status = 'awaiting_review', locked_by = NULL, lock_expires_at = NULL, updated_at = now()
           WHERE id = $1 AND locked_by = $2`,
          [ctx.id, ctx.workerId],
        );
        return "awaiting_review";
      }
      await setStage(ctx, (stage = "company_fit"));
    }
    if (stage === "company_fit") {
      await stageCompanyFit(ctx);
      await setStage(ctx, (stage = "title_fit"));
    }
    if (stage === "title_fit") {
      await stageTitleFit(ctx);
      await setStage(ctx, (stage = "post_checks"));
    }
    if (stage === "post_checks") {
      await stagePostChecks(ctx);
      await setStage(ctx, (stage = "done"));
    }
    await saveStats(ctx.id);
    await q(
      `UPDATE campaigns SET status = 'completed', completed_at = now(), locked_by = NULL, lock_expires_at = NULL,
              error = NULL, updated_at = now()
       WHERE id = $1 AND locked_by = $2`,
      [ctx.id, ctx.workerId],
    );
    return "completed";
  } catch (err) {
    if (err instanceof Stopped) return "stopped";
    throw err;
  }
}
