import QueryStream from "pg-query-stream";
import { pool, q1 } from "@/lib/db";
import { fail, isUuid } from "@/lib/http";
import { cleanCompanyName, cleanFirstName } from "@/lib/rules";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

const FIRST_NAME_COLS = new Set(["first name", "firstname", "first_name"]);
const COMPANY_COLS = new Set(["company name", "organization", "company", "account name"]);
const EMAIL_COLS = new Set(["email", "email address", "work email", "e-mail"]);

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Streams the final qualified list as CSV straight from a Postgres cursor, so exports of
 * any size use constant memory. Original columns are kept (in their original order) with
 * cleaned First Name / Company Name and the normalized email; fit reasons are appended.
 */
export async function GET(req: Request, { params }: Ctx) {
  const { id } = await params;
  if (!isUuid(id)) return fail("Not found", 404);
  const c = await q1(`SELECT name, csv_headers FROM campaigns WHERE id = $1`, [id]);
  if (!c) return fail("Not found", 404);
  const scope = new URL(req.url).searchParams.get("scope") === "all" ? "all" : "qualified";

  let headers: string[] = Array.isArray(c.csv_headers) ? c.csv_headers : [];
  if (!headers.length) {
    const first = await q1(`SELECT raw FROM leads WHERE campaign_id = $1 ORDER BY row_num LIMIT 1`, [id]);
    headers = first ? Object.keys(first.raw) : [];
  }
  const extra =
    scope === "all"
      ? ["Company Fit", "Company Fit Reason", "Title Fit", "Title Fit Reason", "Drop Reason", "Qualified"]
      : ["Company Fit Reason", "Title Fit Reason"];

  const client = await pool().connect();
  const sql = `SELECT l.raw, l.email_norm, l.clean_first_name, l.clean_company_name, l.company_fit, l.title_fit,
                      l.drop_reason, l.qualified, c.reason AS company_reason, t.reason AS title_reason
               FROM leads l
               LEFT JOIN companies c ON c.campaign_id = l.campaign_id AND c.key = l.company_key
               LEFT JOIN titles t ON t.campaign_id = l.campaign_id AND t.key = l.title_key
               WHERE l.campaign_id = $1 ${scope === "qualified" ? "AND l.qualified" : ""}
               ORDER BY l.row_num`;
  const stream = client.query(new QueryStream(sql, [id], { batchSize: 1000 }));
  const enc = new TextEncoder();
  let released = false;
  const release = () => {
    if (!released) {
      released = true;
      client.release();
    }
  };

  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(enc.encode("﻿" + [...headers, ...extra].map(csvCell).join(",") + "\r\n"));
      let buf = "";
      stream.on("data", (r: any) => {
        const raw = r.raw ?? {};
        const cells = headers.map((h) => {
          const key = h.trim().toLowerCase();
          const v = raw[h] ?? raw["﻿" + h] ?? "";
          if (FIRST_NAME_COLS.has(key)) return r.clean_first_name ?? cleanFirstName(v);
          if (COMPANY_COLS.has(key)) return key === "company name" && r.clean_company_name ? r.clean_company_name : cleanCompanyName(v);
          if (EMAIL_COLS.has(key)) return r.email_norm || v;
          return v;
        });
        const tail =
          scope === "all"
            ? [r.company_fit, r.company_reason, r.title_fit, r.title_reason, r.drop_reason, r.qualified ? "yes" : "no"]
            : [r.company_reason, r.title_reason];
        buf += [...cells, ...tail].map(csvCell).join(",") + "\r\n";
        if (buf.length > 64_000) {
          controller.enqueue(enc.encode(buf));
          buf = "";
          if ((controller.desiredSize ?? 1) <= 0) stream.pause(); // backpressure
        }
      });
      stream.on("end", () => {
        if (buf) controller.enqueue(enc.encode(buf));
        controller.close();
        release();
      });
      stream.on("error", (err: Error) => {
        controller.error(err);
        release();
      });
    },
    pull() {
      if (stream.isPaused()) stream.resume();
    },
    cancel() {
      stream.destroy();
      release();
    },
  });

  const filename = `${String(c.name).replace(/[^a-z0-9-_]+/gi, "_")}_${scope}.csv`;
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
