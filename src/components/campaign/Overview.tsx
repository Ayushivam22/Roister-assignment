"use client";

import { Stat } from "@/components/ui";
import type { Campaign } from "./types";

const STEPS = [
  { key: "clean", label: "Import & Clean" },
  { key: "prompts", label: "Prompts" },
  { key: "company_fit", label: "Company Fit" },
  { key: "title_fit", label: "Title Fit" },
  { key: "post_checks", label: "Data Checks" },
  { key: "done", label: "Finalize" },
];
const ORDER = ["import", "clean", "prompts", "company_fit", "title_fit", "post_checks", "done"];

export function progressOf(c: Campaign): { pct: number; label: string } {
  const s = c.stats;
  const frac = (a: number, b: number) => (b ? a / b : 0);
  switch (c.stage) {
    case "import":
    case "clean":
      return { pct: 5, label: "Cleaning leads…" };
    case "prompts":
      return c.status === "awaiting_review"
        ? { pct: 15, label: "Waiting for you to review the generated prompts" }
        : { pct: 10, label: "Generating company-fit and title-fit prompts from the ICP…" };
    case "company_fit":
      return {
        pct: Math.round(15 + 55 * frac(s.companies_scored, s.companies_total)),
        label: `Scoring companies… ${s.companies_scored.toLocaleString()} / ${s.companies_total.toLocaleString()} unique companies`,
      };
    case "title_fit":
      return {
        pct: Math.round(70 + 20 * frac(s.titles_scored, s.titles_total)),
        label: `Scoring titles… ${s.titles_scored.toLocaleString()} / ${s.titles_total.toLocaleString()} unique titles`,
      };
    case "post_checks":
      return {
        pct: Math.round(90 + 10 * frac(s.post_checks_done, s.post_checks_total)),
        label: `Running data checks… ${s.post_checks_done.toLocaleString()} / ${s.post_checks_total.toLocaleString()}`,
      };
    default:
      return { pct: 100, label: "Completed" };
  }
}

function Stepper({ c }: { c: Campaign }) {
  const current = ORDER.indexOf(c.stage === "import" ? "clean" : c.stage);
  return (
    <ol className="flex items-center">
      {STEPS.map((step, i) => {
        const idx = ORDER.indexOf(step.key);
        const done = idx < current || c.stage === "done";
        const active = idx === current && c.stage !== "done";
        return (
          <li key={step.key} className="flex flex-1 items-center last:flex-none">
            <div className="flex flex-col items-center gap-1.5">
              <div
                className={`flex h-7 w-7 items-center justify-center rounded-full border-2 text-xs font-semibold ${
                  done ? "border-blue-600 bg-blue-600 text-white" : active ? "border-blue-600 bg-white text-blue-600" : "border-slate-300 bg-white text-slate-400"
                }`}
              >
                {done ? "✓" : i + 1}
              </div>
              <span className={`whitespace-nowrap text-xs ${active ? "font-medium text-blue-700" : "text-slate-500"}`}>{step.label}</span>
            </div>
            {i < STEPS.length - 1 && <div className={`mx-2 mb-5 h-0.5 flex-1 ${done ? "bg-blue-600" : "bg-slate-200"}`} />}
          </li>
        );
      })}
    </ol>
  );
}

export function Overview({ c }: { c: Campaign }) {
  const s = c.stats;
  const p = progressOf(c);
  const reached = (stage: string) => ORDER.indexOf(c.stage) > ORDER.indexOf(stage);
  const show = (stage: string, v: number) => (reached(stage) || c.stage === "done" ? v : null);

  const breakdown: Array<[string, number | null, string?]> = [
    ["Total imported leads", s.total_imported],
    ["Rows that could not be parsed (import errors)", s.import_errors, "muted"],
    ["Blank emails (dropped)", show("clean", s.dropped_blank_email), "drop"],
    ["Malformed emails (dropped)", show("clean", s.dropped_malformed_email), "drop"],
    ["Duplicate emails (dropped)", show("clean", s.dropped_duplicate_email), "drop"],
    ["Leads remaining after preprocessing", show("clean", s.after_cleaning), "strong"],
    [`Company fit (${s.companies_fit.toLocaleString()} of ${s.companies_total.toLocaleString()} unique companies)`, show("company_fit", s.company_fit)],
    ["Company no fit (dropped)", show("company_fit", s.company_no_fit), "drop"],
    [`Title fit (${s.titles_fit.toLocaleString()} of ${s.titles_total.toLocaleString()} unique titles)`, show("title_fit", s.title_fit)],
    ["Title no fit (dropped)", show("title_fit", s.title_no_fit), "drop"],
    ["Personal email addresses (dropped)", show("post_checks", s.dropped_personal_email), "drop"],
    ["Email / company domain mismatch (dropped)", show("post_checks", s.dropped_domain_mismatch), "drop"],
    ["Final qualified leads", show("post_checks", s.final_qualified), "final"],
  ];

  return (
    <div className="space-y-5">
      <div className="card p-5">
        <Stepper c={c} />
        <div className="mt-5">
          <div className="mb-1.5 flex justify-between text-sm">
            <span className="text-slate-600">{c.status === "paused" ? `Paused — ${p.label}` : c.status === "failed" ? "Failed" : p.label}</span>
            <span className="font-medium tabular-nums">{p.pct}%</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full transition-all duration-500 ${c.status === "failed" ? "bg-red-500" : c.status === "paused" ? "bg-orange-400" : "bg-blue-600"}`}
              style={{ width: `${p.pct}%` }}
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Total Imported" value={s.total_imported} />
        <Stat label="After Cleaning" value={show("clean", s.after_cleaning)} />
        <Stat label="Company Fit" value={show("company_fit", s.company_fit)} />
        <Stat label="Title Fit" value={show("title_fit", s.title_fit)} />
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat label="Dropped – Personal Email" value={show("post_checks", s.dropped_personal_email)} tone="red" />
        <Stat label="Dropped – Domain Mismatch" value={show("post_checks", s.dropped_domain_mismatch)} tone="red" />
        <Stat label="Final Qualified Leads" value={show("post_checks", s.final_qualified)} tone="green" />
      </div>

      <div className="card p-5">
        <h3 className="mb-3 font-semibold">Processing Breakdown</h3>
        <table className="w-full text-sm">
          <tbody>
            {breakdown.map(([label, v, kind]) => (
              <tr key={label} className={`border-b border-slate-100 last:border-0 ${kind === "final" ? "font-semibold" : ""}`}>
                <td className={`py-2 ${kind === "muted" ? "text-slate-500" : kind === "strong" ? "font-medium" : ""}`}>{label}</td>
                <td className={`py-2 text-right tabular-nums ${kind === "drop" && v ? "text-red-600" : kind === "final" ? "text-green-700" : ""}`}>
                  {v === null ? <span className="text-slate-300">—</span> : v.toLocaleString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
