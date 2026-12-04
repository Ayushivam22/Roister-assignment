// Create + upload + start a campaign through the HTTP API (same calls the browser makes).
// usage: node scripts/api-upload.mjs <leads.csv> <icp.pdf> "<name>" [auto] [baseUrl]
import { readFileSync } from "node:fs";
import Papa from "papaparse";
const [csvPath, icpPath, name = "API upload", auto, B = "http://localhost:3000"] = process.argv.slice(2);
const parsed = Papa.parse(readFileSync(csvPath, "utf8"), { header: true, skipEmptyLines: "greedy" });
const j = async (r) => { const t = await r.text(); if (!r.ok) throw new Error(r.status + " " + t); return JSON.parse(t); };
const post = (path, body) => fetch(B + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then(j);
const { id } = await post("/api/campaigns", { name, autoStart: auto === "auto", csvFilename: csvPath.split("/").pop(), headers: parsed.meta.fields });
const fd = new FormData();
fd.append("file", new Blob([readFileSync(icpPath)], { type: "application/pdf" }), icpPath.split("/").pop());
await fetch(`${B}/api/campaigns/${id}/icp`, { method: "POST", body: fd }).then(j);
for (let i = 0; i < parsed.data.length; i += 1000) await post(`/api/campaigns/${id}/leads`, { startRow: i + 1, rows: parsed.data.slice(i, i + 1000) });
await post(`/api/campaigns/${id}/start`, {});
console.log(id);
