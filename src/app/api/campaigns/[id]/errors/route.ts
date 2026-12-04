import { q } from "@/lib/db";
import { fail, handler, isUuid, json } from "@/lib/http";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const GET = handler(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  if (!isUuid(id)) return fail("Not found", 404);
  const rows = await q(
    `SELECT row_num, message, raw_line FROM import_errors WHERE campaign_id = $1 ORDER BY row_num LIMIT 500`,
    [id],
  );
  return json(rows);
});
