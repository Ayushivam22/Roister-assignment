"use client";

import { useEffect, useState } from "react";
import { api } from "@/components/ui";
import type { Campaign } from "./types";

export function Files({ c }: { c: Campaign }) {
  const [errors, setErrors] = useState<Array<{ row_num: number; message: string; raw_line: string }> | null>(null);
  useEffect(() => {
    api(`/api/campaigns/${c.id}/errors`).then(setErrors).catch(() => setErrors([]));
  }, [c.id]);

  return (
    <div className="space-y-5">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="card p-5">
          <div className="text-xs uppercase tracking-wide text-slate-500">Leads CSV</div>
          <div className="mt-1 font-medium">{c.csv_filename ?? "—"}</div>
          <div className="mt-1 text-sm text-slate-500">{c.stats.total_imported.toLocaleString()} rows imported</div>
        </div>
        <div className="card p-5">
          <div className="text-xs uppercase tracking-wide text-slate-500">ICP</div>
          <div className="mt-1 font-medium">{c.icp_filename ?? "—"}</div>
          <div className="mt-1 text-sm text-slate-500">{(c.icp_text ?? "").length.toLocaleString()} characters extracted</div>
        </div>
      </div>
      <div className="card p-5">
        <h3 className="mb-2 font-semibold">ICP text (as read by the app)</h3>
        <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-4 text-xs text-slate-700">{c.icp_text}</pre>
      </div>
      <div className="card p-5">
        <h3 className="mb-2 font-semibold">Import errors</h3>
        {errors === null ? (
          <div className="text-sm text-slate-400">Loading…</div>
        ) : errors.length === 0 ? (
          <div className="text-sm text-slate-500">Every row was parsed successfully.</div>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-slate-500">
              <tr><th className="py-1">Row</th><th>Error</th><th>Content</th></tr>
            </thead>
            <tbody>
              {errors.map((e, i) => (
                <tr key={i} className="border-t border-slate-100 align-top">
                  <td className="py-1.5 pr-3 tabular-nums">{e.row_num}</td>
                  <td className="pr-3 text-red-600">{e.message}</td>
                  <td className="max-w-md truncate font-mono text-xs text-slate-500">{e.raw_line}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
