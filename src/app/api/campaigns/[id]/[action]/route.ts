import { pool, q, q1 } from "@/lib/db";
import { fail, handler, isUuid, json } from "@/lib/http";
import { saveStats } from "@/lib/stats";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string; action: string }> };

/**
 * Campaign state transitions:
 *  start   draft            -> queued (stage clean)
 *  approve awaiting_review  -> queued (stage company_fit)   — prompts reviewed
 *  pause   queued|running   -> paused (worker stops at the next batch boundary)
 *  resume  paused|failed    -> queued (continues from the last completed batch)
 *  rerun   not running      -> queued (stage company_fit, fit results reset; keeps cleaning)
 */
export const POST = handler(async (_req: Request, { params }: Ctx) => {
  const { id, action } = await params;
  if (!isUuid(id)) return fail("Not found", 404);
  const c = await q1(
    `SELECT status, stage, icp_text IS NOT NULL AS has_icp,
            (SELECT count(*)::int FROM leads WHERE campaign_id = $1) AS leads
     FROM campaigns WHERE id = $1`,
    [id],
  );
  if (!c) return fail("Not found", 404);

  switch (action) {
    case "start": {
      if (c.status !== "draft") return fail("Campaign already started", 409);
      if (!c.has_icp) return fail("Upload an ICP first");
      if (!c.leads) return fail("No leads were imported");
      await q(`UPDATE campaigns SET status = 'queued', stage = 'clean', updated_at = now() WHERE id = $1`, [id]);
      await saveStats(id);
      return json({ ok: true });
    }
    case "approve": {
      const r = await q1(
        `UPDATE campaigns SET status = 'queued', stage = 'company_fit', updated_at = now()
         WHERE id = $1 AND status = 'awaiting_review' AND company_prompt IS NOT NULL RETURNING id`,
        [id],
      );
      return r ? json({ ok: true }) : fail("Campaign is not waiting for prompt review", 409);
    }
    case "pause": {
      const r = await q1(
        `UPDATE campaigns SET status = 'paused', updated_at = now()
         WHERE id = $1 AND status IN ('queued', 'running') RETURNING id`,
        [id],
      );
      return r ? json({ ok: true }) : fail("Campaign is not running", 409);
    }
    case "resume": {
      const r = await q1(
        `UPDATE campaigns SET status = CASE WHEN stage = 'prompts' AND company_prompt IS NOT NULL AND NOT auto_start
                                            THEN 'awaiting_review' ELSE 'queued' END,
                error = NULL, updated_at = now()
         WHERE id = $1 AND status IN ('paused', 'failed') RETURNING id`,
        [id],
      );
      return r ? json({ ok: true }) : fail("Campaign is not paused", 409);
    }
    case "rerun": {
      if (["running", "queued", "draft"].includes(c.status)) return fail("Pause the campaign first", 409);
      if (["import", "clean"].includes(c.stage)) return fail("Cleaning has not finished yet", 409);
      const client = await pool().connect();
      try {
        await client.query("BEGIN");
        await client.query(
          `UPDATE leads SET company_fit = NULL, title_fit = NULL, post_checked = false, qualified = false,
                  clean_first_name = NULL, clean_company_name = NULL,
                  drop_reason = CASE WHEN drop_reason IN ('blank_email','malformed_email','duplicate_email')
                                     THEN drop_reason END
           WHERE campaign_id = $1`,
          [id],
        );
        await client.query(`UPDATE companies SET fit = NULL, reason = NULL, attempts = 0 WHERE campaign_id = $1`, [id]);
        await client.query(`DELETE FROM titles WHERE campaign_id = $1`, [id]);
        await client.query(
          `UPDATE campaigns SET status = 'queued', stage = 'company_fit', completed_at = NULL, error = NULL,
                  updated_at = now() WHERE id = $1`,
          [id],
        );
        await client.query("COMMIT");
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally {
        client.release();
      }
      await saveStats(id);
      return json({ ok: true });
    }
    default:
      return fail("Unknown action", 404);
  }
});
