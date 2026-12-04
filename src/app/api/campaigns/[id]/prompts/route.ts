import { q1 } from "@/lib/db";
import { fail, handler, isUuid, json } from "@/lib/http";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const PATCH = handler(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  if (!isUuid(id)) return fail("Not found", 404);
  const body = await req.json();
  const companyPrompt = String(body.companyPrompt ?? "").trim();
  const titlePrompt = String(body.titlePrompt ?? "").trim();
  if (!companyPrompt || !titlePrompt) return fail("Both prompts are required");
  const row = await q1(
    `UPDATE campaigns SET company_prompt = $2, title_prompt = $3, prompts_edited_at = now(), updated_at = now()
     WHERE id = $1 AND status <> 'running' RETURNING id`,
    [id, companyPrompt, titlePrompt],
  );
  if (!row) return fail("Pause the campaign before editing prompts", 409);
  return json({ ok: true });
});
