import { q, q1 } from "@/lib/db";
import { fail, handler, isUuid, json } from "@/lib/http";
import { computeStats } from "@/lib/stats";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const GET = handler(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  if (!isUuid(id)) return fail("Not found", 404);
  const c = await q1(
    `SELECT id, name, status, stage, auto_start, csv_filename, icp_filename, icp_text,
            company_prompt, title_prompt, prompts_generated_at, prompts_edited_at, error,
            started_at, completed_at, created_at, updated_at,
            (lock_expires_at IS NOT NULL AND lock_expires_at > now()) AS worker_active
     FROM campaigns WHERE id = $1`,
    [id],
  );
  if (!c) return fail("Not found", 404);
  const stats = await computeStats(id);
  return json({ ...c, stats });
});

export const DELETE = handler(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  if (!isUuid(id)) return fail("Not found", 404);
  await q(`DELETE FROM campaigns WHERE id = $1`, [id]);
  return json({ ok: true });
});
