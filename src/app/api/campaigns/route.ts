import { q, q1 } from "@/lib/db";
import { fail, handler, json } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = handler(async () => {
  const rows = await q(
    `SELECT c.id, c.name, c.status, c.stage, c.created_at, c.updated_at, c.error,
            (SELECT count(*)::int FROM leads l WHERE l.campaign_id = c.id) AS leads,
            (SELECT count(*)::int FROM leads l WHERE l.campaign_id = c.id AND l.qualified) AS qualified
     FROM campaigns c ORDER BY c.created_at DESC LIMIT 200`,
  );
  return json(rows);
});

export const POST = handler(async (req: Request) => {
  const body = await req.json().catch(() => ({}));
  const name = String(body.name ?? "").trim();
  if (!name) return fail("Campaign name is required");
  const row = await q1(
    `INSERT INTO campaigns (name, auto_start, csv_filename, csv_headers)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [
      name.slice(0, 200),
      Boolean(body.autoStart),
      body.csvFilename ? String(body.csvFilename).slice(0, 300) : null,
      JSON.stringify(Array.isArray(body.headers) ? body.headers.map((h: unknown) => String(h).replace(/^﻿/, "")) : []),
    ],
  );
  return json(row, 201);
});
