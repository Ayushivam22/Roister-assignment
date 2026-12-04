import { q, q1 } from "@/lib/db";
import { fail, handler, isUuid, json } from "@/lib/http";
import { importChunk } from "@/lib/importer";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/** Upload one chunk of parsed CSV rows (the browser streams the file in chunks). */
export const POST = handler(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  if (!isUuid(id)) return fail("Not found", 404);
  const c = await q1(`SELECT status FROM campaigns WHERE id = $1`, [id]);
  if (!c) return fail("Not found", 404);
  if (c.status !== "draft") return fail("Leads can only be imported before processing starts", 409);
  const body = await req.json();
  if (!Array.isArray(body.rows) || typeof body.startRow !== "number") return fail("Invalid chunk");
  const res = await importChunk(id, { startRow: body.startRow, rows: body.rows, errors: body.errors ?? [] });
  return json(res);
});

const STATUS_FILTERS: Record<string, string> = {
  qualified: "l.qualified",
  dropped: "l.drop_reason IS NOT NULL",
  pending: "l.drop_reason IS NULL AND NOT l.qualified",
};
const DROP_REASONS = [
  "blank_email", "malformed_email", "duplicate_email", "company_no_fit",
  "title_no_fit", "personal_email", "domain_mismatch",
];

/** Paginated, filterable lead list. */
export const GET = handler(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  if (!isUuid(id)) return fail("Not found", 404);
  const url = new URL(req.url);
  const page = Math.max(1, Number(url.searchParams.get("page") ?? 1));
  const pageSize = Math.min(200, Math.max(10, Number(url.searchParams.get("pageSize") ?? 50)));
  const where: string[] = ["l.campaign_id = $1"];
  const args: unknown[] = [id];

  const cf = url.searchParams.get("companyFit");
  if (cf === "fit" || cf === "no_fit") { args.push(cf); where.push(`l.company_fit = $${args.length}`); }
  if (cf === "unscored") where.push("l.company_fit IS NULL");
  const tf = url.searchParams.get("titleFit");
  if (tf === "fit" || tf === "no_fit") { args.push(tf); where.push(`l.title_fit = $${args.length}`); }
  if (tf === "unscored") where.push("l.title_fit IS NULL");
  const status = url.searchParams.get("status") ?? "all";
  if (STATUS_FILTERS[status]) where.push(STATUS_FILTERS[status]);
  else if (DROP_REASONS.includes(status)) { args.push(status); where.push(`l.drop_reason = $${args.length}`); }
  const search = (url.searchParams.get("q") ?? "").trim();
  if (search) {
    args.push(`%${search.toLowerCase()}%`);
    where.push(`(l.email_norm LIKE $${args.length} OR lower(l.company_name) LIKE $${args.length} OR lower(l.title) LIKE $${args.length})`);
  }

  const whereSql = where.join(" AND ");
  const [{ total }] = await q(`SELECT count(*)::int AS total FROM leads l WHERE ${whereSql}`, args);
  const rows = await q(
    `SELECT l.id, l.row_num, l.email_raw, l.email_norm, l.first_name, l.last_name, l.title,
            l.company_name, l.company_domain, l.clean_first_name, l.clean_company_name,
            l.company_fit, l.title_fit, l.drop_reason, l.qualified,
            c.reason AS company_reason, t.reason AS title_reason
     FROM leads l
     LEFT JOIN companies c ON c.campaign_id = l.campaign_id AND c.key = l.company_key
     LEFT JOIN titles t ON t.campaign_id = l.campaign_id AND t.key = l.title_key
     WHERE ${whereSql}
     ORDER BY l.row_num
     LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
    args,
  );
  return json({ total, page, pageSize, rows });
});
