import { q, q1 } from "@/lib/db";
import { fail, handler, isUuid, json } from "@/lib/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

async function pdfToText(buf: ArrayBuffer): Promise<string> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  const { text } = await extractText(pdf, { mergePages: true });
  return (Array.isArray(text) ? text.join("\n") : text).replace(/[ \t]+\n/g, "\n").trim();
}

/** Upload the ICP (PDF, or plain text / markdown) and store its extracted text. */
export const POST = handler(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  if (!isUuid(id)) return fail("Not found", 404);
  const c = await q1(`SELECT status FROM campaigns WHERE id = $1`, [id]);
  if (!c) return fail("Not found", 404);
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return fail("No file uploaded");
  if (file.size > 20 * 1024 * 1024) return fail("ICP file too large (max 20 MB)");
  const buf = await file.arrayBuffer();
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  let text: string;
  try {
    text = isPdf ? await pdfToText(buf) : new TextDecoder().decode(buf);
  } catch (e) {
    return fail(`Could not read the ICP file: ${(e as Error).message}`);
  }
  if (text.trim().length < 20) return fail("Could not extract text from the ICP file (is it a scanned image?)");
  await q(`UPDATE campaigns SET icp_text = $2, icp_filename = $3, updated_at = now() WHERE id = $1`, [
    id,
    text,
    file.name.slice(0, 300),
  ]);
  return json({ ok: true, chars: text.length });
});
