import { q } from "./db";
import {
  companyKey,
  domainFromWebsite,
  emailDomain,
  isValidEmail,
  normalizeEmail,
  titleKey,
} from "./rules";

export type RawRow = Record<string, unknown>;

const ALIASES: Record<string, string[]> = {
  email: ["email", "email address", "work email", "e-mail"],
  first: ["first name", "firstname", "first_name"],
  last: ["last name", "lastname", "last_name"],
  title: ["title", "job title", "position"],
  company: ["company name", "organization", "company", "account name"],
  website: ["company website", "website", "company domain", "domain"],
};

function pick(row: RawRow, field: keyof typeof ALIASES, keyMap: Map<string, string>): string {
  for (const alias of ALIASES[field]) {
    const k = keyMap.get(alias);
    if (k !== undefined) {
      const v = row[k];
      if (v !== undefined && v !== null && String(v).trim() !== "") return String(v);
    }
  }
  return "";
}

export interface ImportChunk {
  startRow: number; // 1-based data row number of rows[0]
  /** null entries are rows the browser could not parse (reported in `errors`); kept for stable row numbering */
  rows: Array<RawRow | null>;
  errors?: Array<{ row: number; message: string; raw?: string }>;
}

/**
 * Bulk-insert one uploaded chunk. Idempotent: re-sending a chunk is a no-op thanks to
 * UNIQUE(campaign_id,row_num), so the browser can safely retry failed chunk uploads.
 */
export async function importChunk(campaignId: string, chunk: ImportChunk) {
  const rowNums: number[] = [];
  const raws: string[] = [];
  const emailRaw: string[] = [];
  const emailNorm: string[] = [];
  const emailValid: boolean[] = [];
  const first: string[] = [];
  const last: string[] = [];
  const title: string[] = [];
  const company: string[] = [];
  const domain: string[] = [];
  const cKey: string[] = [];
  const tKey: string[] = [];
  const errors = [...(chunk.errors ?? [])];

  chunk.rows.forEach((row, i) => {
    const rowNum = chunk.startRow + i;
    if (row === null) return;
    try {
      if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error("Row is not an object");
      const keyMap = new Map<string, string>();
      for (const k of Object.keys(row)) keyMap.set(k.replace(/^﻿/, "").trim().toLowerCase(), k);
      const e = normalizeEmail(pick(row, "email", keyMap));
      const site = pick(row, "website", keyMap);
      const dom = domainFromWebsite(site);
      const comp = pick(row, "company", keyMap);
      const t = pick(row, "title", keyMap);
      rowNums.push(rowNum);
      raws.push(JSON.stringify(row));
      emailRaw.push(pick(row, "email", keyMap));
      emailNorm.push(e);
      emailValid.push(isValidEmail(e));
      first.push(pick(row, "first", keyMap));
      last.push(pick(row, "last", keyMap));
      title.push(t);
      company.push(comp);
      domain.push(dom);
      cKey.push(companyKey(dom, comp, isValidEmail(e) ? emailDomain(e) : ""));
      tKey.push(titleKey(t));
    } catch (err) {
      errors.push({ row: rowNum, message: (err as Error).message, raw: safeStr(row) });
    }
  });

  let inserted = 0;
  if (rowNums.length) {
    const res = await q<{ n: number }>(
      `WITH ins AS (
         INSERT INTO leads (campaign_id, row_num, raw, email_raw, email_norm, email_valid,
                            first_name, last_name, title, company_name, company_domain, company_key, title_key)
         SELECT $1, u.row_num, u.raw::jsonb, u.email_raw, u.email_norm, u.email_valid,
                u.first_name, u.last_name, u.title, u.company_name, u.company_domain, u.company_key, u.title_key
         FROM unnest($2::int[], $3::text[], $4::text[], $5::text[], $6::bool[], $7::text[], $8::text[],
                     $9::text[], $10::text[], $11::text[], $12::text[], $13::text[])
              AS u(row_num, raw, email_raw, email_norm, email_valid, first_name, last_name, title,
                   company_name, company_domain, company_key, title_key)
         ON CONFLICT (campaign_id, row_num) DO NOTHING
         RETURNING 1)
       SELECT count(*)::int AS n FROM ins`,
      [campaignId, rowNums, raws, emailRaw, emailNorm, emailValid, first, last, title, company, domain, cKey, tKey],
    );
    inserted = res[0]?.n ?? 0;
  }

  if (errors.length) {
    await q(
      `INSERT INTO import_errors (campaign_id, row_num, raw_line, message)
       SELECT $1, u.r, u.raw, u.msg FROM unnest($2::int[], $3::text[], $4::text[]) AS u(r, raw, msg)`,
      [campaignId, errors.map((e) => e.row), errors.map((e) => (e.raw ?? "").slice(0, 2000)), errors.map((e) => e.message.slice(0, 500))],
    );
  }
  return { inserted, errors: errors.length };
}

function safeStr(v: unknown): string {
  try {
    return typeof v === "string" ? v : JSON.stringify(v);
  } catch {
    return String(v);
  }
}
