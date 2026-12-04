"use client";

import { useEffect, useState } from "react";
import { api, FitBadge } from "@/components/ui";
import type { Campaign } from "./types";

interface LeadRow {
  id: string;
  row_num: number;
  email_raw: string | null;
  email_norm: string | null;
  first_name: string | null;
  last_name: string | null;
  title: string | null;
  company_name: string | null;
  clean_first_name: string | null;
  clean_company_name: string | null;
  company_fit: string | null;
  title_fit: string | null;
  drop_reason: string | null;
  qualified: boolean;
  company_reason: string | null;
  title_reason: string | null;
}

const DROP_LABEL: Record<string, string> = {
  blank_email: "Blank email",
  malformed_email: "Malformed email",
  duplicate_email: "Duplicate email",
  company_no_fit: "Company no fit",
  title_no_fit: "Title no fit",
  personal_email: "Personal email",
  domain_mismatch: "Domain mismatch",
};

function Select(props: { value: string; onChange: (v: string) => void; options: Array<[string, string]> }) {
  return (
    <select className="input w-auto py-1.5" value={props.value} onChange={(e) => props.onChange(e.target.value)}>
      {props.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}

export function Leads({ c }: { c: Campaign }) {
  const [companyFit, setCompanyFit] = useState("all");
  const [titleFit, setTitleFit] = useState("all");
  const [status, setStatus] = useState(c.status === "completed" ? "qualified" : "all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ total: number; rows: LeadRow[]; pageSize: number } | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams({ page: String(page), pageSize: "50", status, companyFit, titleFit, q: search });
    setLoading(true);
    const t = setTimeout(() => {
      api(`/api/campaigns/${c.id}/leads?${params}`)
        .then(setData)
        .finally(() => setLoading(false));
    }, search ? 250 : 0);
    return () => clearTimeout(t);
  }, [c.id, page, status, companyFit, titleFit, search, c.stage]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const reset = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(1); };

  return (
    <div className="card">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 p-4">
        <Select value={companyFit} onChange={reset(setCompanyFit)} options={[["all", "Company Fit: All"], ["fit", "Company: Fit"], ["no_fit", "Company: No fit"], ["unscored", "Company: Not scored"]]} />
        <Select value={titleFit} onChange={reset(setTitleFit)} options={[["all", "Title Fit: All"], ["fit", "Title: Fit"], ["no_fit", "Title: No fit"], ["unscored", "Title: Not scored"]]} />
        <Select
          value={status}
          onChange={reset(setStatus)}
          options={[["all", "Status: All"], ["qualified", "Qualified"], ["dropped", "Dropped (any)"], ["pending", "In progress"], ...Object.entries(DROP_LABEL).map(([k, v]) => [k, `Dropped: ${v}`] as [string, string])]}
        />
        <input className="input w-56 py-1.5" placeholder="Search email, company, title…" value={search} onChange={(e) => reset(setSearch)(e.target.value)} />
        <div className="ml-auto flex gap-2">
          <a className="btn-secondary" href={`/api/campaigns/${c.id}/export?scope=all`} title="All leads with fit results and drop reasons">⤓ All leads</a>
          <a
            className={`btn-primary ${c.status !== "completed" ? "pointer-events-none opacity-50" : ""}`}
            href={`/api/campaigns/${c.id}/export`}
            aria-disabled={c.status !== "completed"}
          >
            ⤓ Export qualified CSV
          </a>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2.5">#</th>
              <th className="px-4 py-2.5">Email</th>
              <th className="px-4 py-2.5">First Name</th>
              <th className="px-4 py-2.5">Company</th>
              <th className="px-4 py-2.5">Title</th>
              <th className="px-4 py-2.5">Company Fit</th>
              <th className="px-4 py-2.5">Title Fit</th>
              <th className="px-4 py-2.5">Status</th>
            </tr>
          </thead>
          <tbody className={loading ? "opacity-60" : ""}>
            {data?.rows.length === 0 && (
              <tr><td colSpan={8} className="px-4 py-10 text-center text-slate-400">No leads match these filters.</td></tr>
            )}
            {data?.rows.map((r) => (
              <tr key={r.id} className="border-t border-slate-100 hover:bg-slate-50">
                <td className="px-4 py-2 text-xs tabular-nums text-slate-400">{r.row_num}</td>
                <td className="max-w-[240px] truncate px-4 py-2" title={r.email_raw ?? ""}>{r.email_norm || <span className="text-slate-300">(blank)</span>}</td>
                <td className="px-4 py-2" title={r.first_name ?? ""}>{r.clean_first_name ?? r.first_name}</td>
                <td className="max-w-[220px] truncate px-4 py-2" title={r.company_name ?? ""}>{r.clean_company_name ?? r.company_name}</td>
                <td className="max-w-[220px] truncate px-4 py-2" title={r.title ?? ""}>{r.title}</td>
                <td className="px-4 py-2"><FitBadge value={r.company_fit} reason={r.company_reason} /></td>
                <td className="px-4 py-2"><FitBadge value={r.title_fit} reason={r.title_reason} /></td>
                <td className="whitespace-nowrap px-4 py-2 text-xs">
                  {r.qualified ? (
                    <span className="font-medium text-green-700">Qualified</span>
                  ) : r.drop_reason ? (
                    <span className="text-red-600">{DROP_LABEL[r.drop_reason] ?? r.drop_reason}</span>
                  ) : (
                    <span className="text-slate-400">Pending</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-sm text-slate-500">
        <span>
          {data ? `${((page - 1) * data.pageSize + (data.rows.length ? 1 : 0)).toLocaleString()}–${((page - 1) * data.pageSize + data.rows.length).toLocaleString()} of ${data.total.toLocaleString()}` : "…"}
        </span>
        <div className="flex items-center gap-2">
          <button className="btn-secondary px-2.5 py-1" disabled={page <= 1} onClick={() => setPage(page - 1)}>‹</button>
          <span>Page {page} / {pages}</span>
          <button className="btn-secondary px-2.5 py-1" disabled={page >= pages} onClick={() => setPage(page + 1)}>›</button>
        </div>
      </div>
    </div>
  );
}
