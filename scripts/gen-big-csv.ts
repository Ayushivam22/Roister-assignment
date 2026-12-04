/**
 * Inflate a leads CSV for load testing:  tsx scripts/gen-big-csv.ts <in.csv> <out.csv> [rows=20000]
 * Copies rows with unique emails and spreads them over many synthetic company domains.
 */
import { readFileSync, writeFileSync } from "node:fs";
import Papa from "papaparse";

const [input, output, n = "20000"] = process.argv.slice(2);
const target = Number(n);
const src = Papa.parse<Record<string, string>>(readFileSync(input, "utf8"), { header: true, skipEmptyLines: "greedy" });
const out: Record<string, string>[] = [];
for (let i = 0; out.length < target; i++) {
  const r = { ...src.data[i % src.data.length] };
  const v = Math.floor(i / src.data.length);
  if (v > 0 && r.Email && r.Email.includes("@")) {
    const [local, dom] = r.Email.trim().split("@");
    const co = v % 60; // ~60 variants of each company
    r.Email = `${local}${v}@${co ? `v${co}` : ""}${dom}`;
    if (r["Company Website"]) r["Company Website"] = r["Company Website"].replace(/(https?:\/\/)?(www\.)?/, `$1$2${co ? `v${co}` : ""}`);
    r["Company Name"] = co ? `${r["Company Name"]} ${co}` : r["Company Name"];
  }
  out.push(r);
}
writeFileSync(output, Papa.unparse(out, { columns: src.meta.fields }));
console.log(`wrote ${out.length} rows to ${output}`);
