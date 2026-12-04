/**
 * Headless end-to-end run of the whole pipeline (no browser), useful for local checks and
 * load tests:   tsx scripts/smoke.ts <leads.csv> <icp.pdf|txt> [--auto]
 * Set LLM_PROVIDER=mock to run without a Gemini key.
 */
import "../src/lib/load-env";
import { readFileSync } from "node:fs";
import Papa from "papaparse";
import { q, q1, pool } from "../src/lib/db";
import { importChunk } from "../src/lib/importer";
import { computeStats } from "../src/lib/stats";
import { startWorker } from "../src/worker/runner";

const [csvPath, icpPath] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!csvPath || !icpPath) {
  console.error("usage: tsx scripts/smoke.ts <leads.csv> <icp.pdf|txt>");
  process.exit(1);
}

await pool().query(readFileSync("db/schema.sql", "utf8"));

let icpText: string;
if (icpPath.endsWith(".pdf")) {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(readFileSync(icpPath)));
  const { text } = await extractText(pdf, { mergePages: true });
  icpText = String(text);
} else icpText = readFileSync(icpPath, "utf8");

const t0 = Date.now();
const parsed = Papa.parse<Record<string, string>>(readFileSync(csvPath, "utf8"), {
  header: true,
  skipEmptyLines: "greedy",
});
const headers = (parsed.meta.fields ?? []).map((h) => h.replace(/^﻿/, ""));
const { id } = (await q1(
  `INSERT INTO campaigns (name, auto_start, csv_filename, csv_headers, icp_text, icp_filename)
   VALUES ($1, true, $2, $3, $4, $5) RETURNING id`,
  [`smoke ${new Date().toISOString()}`, csvPath, JSON.stringify(headers), icpText, icpPath],
))!;
const badRows = new Set(parsed.errors.filter((e) => e.row !== undefined).map((e) => e.row!));
const CHUNK = 1000;
for (let i = 0; i < parsed.data.length; i += CHUNK) {
  const rows = parsed.data.slice(i, i + CHUNK).map((r, j) => (badRows.has(i + j) ? null : r));
  const errors = rows.flatMap((r, j) => (r === null ? [{ row: i + j + 1, message: "CSV parse error" }] : []));
  await importChunk(id, { startRow: i + 1, rows, errors });
}
console.log(`imported ${parsed.data.length} rows in ${Date.now() - t0}ms`);
await q(`UPDATE campaigns SET status = 'queued', stage = 'clean' WHERE id = $1`, [id]);

startWorker();
for (;;) {
  await new Promise((r) => setTimeout(r, 1000));
  const c = await q1(`SELECT status, stage, error FROM campaigns WHERE id = $1`, [id]);
  if (["completed", "failed", "awaiting_review"].includes(c.status)) {
    console.log(`status=${c.status} stage=${c.stage} error=${c.error ?? ""} total=${Date.now() - t0}ms`);
    break;
  }
}
console.log(await computeStats(id));
const sample = await q(
  `SELECT email_norm, first_name, clean_first_name, company_name, clean_company_name, company_fit, title_fit, drop_reason, qualified
   FROM leads WHERE campaign_id = $1 AND (company_domain IN ('acme.com','gmail.com') OR qualified) ORDER BY row_num LIMIT 60`,
  [id],
);
console.table(sample);
process.exit(0);
