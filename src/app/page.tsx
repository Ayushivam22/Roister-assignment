"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, fmtDate, StatusBadge } from "@/components/ui";

interface Row {
  id: string;
  name: string;
  status: string;
  stage: string;
  leads: number;
  qualified: number;
  created_at: string;
  error: string | null;
}

export default function Dashboard() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function load() {
    try {
      setRows(await api<Row[]>("/api/campaigns"));
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  useEffect(() => {
    load();
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, []);

  async function act(id: string, action: string) {
    try {
      if (action === "delete") {
        if (!window.confirm("Delete this campaign and all its leads?")) return;
        await api(`/api/campaigns/${id}`, { method: "DELETE" });
      } else await api(`/api/campaigns/${id}/${action}`, { method: "POST" });
      load();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Campaigns</h1>
        <Link href="/campaigns/new" className="btn-primary">+ Create Campaign</Link>
      </div>
      {err && <div className="mb-4 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700">{err}</div>}
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Campaign Name</th>
              <th className="px-4 py-3 text-right">Leads</th>
              <th className="px-4 py-3 text-right">Qualified</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Created</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows === null && (
              <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-400">Loading…</td></tr>
            )}
            {rows?.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-12 text-center text-slate-500">
                  No campaigns yet. <Link href="/campaigns/new" className="text-blue-600 underline">Create your first campaign</Link>.
                </td>
              </tr>
            )}
            {rows?.map((r) => (
              <tr key={r.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                <td className="px-4 py-3 font-medium">
                  <Link href={`/campaigns/${r.id}`} className="hover:text-blue-600">{r.name}</Link>
                </td>
                <td className="px-4 py-3 text-right tabular-nums">{r.leads.toLocaleString()}</td>
                <td className="px-4 py-3 text-right tabular-nums">{r.status === "completed" ? r.qualified.toLocaleString() : "—"}</td>
                <td className="px-4 py-3"><StatusBadge status={r.status} /></td>
                <td className="px-4 py-3 text-slate-500">{fmtDate(r.created_at)}</td>
                <td className="space-x-2 whitespace-nowrap px-4 py-3 text-right">
                  {["queued", "running"].includes(r.status) && (
                    <button className="text-xs text-slate-600 hover:underline" onClick={() => act(r.id, "pause")}>Pause</button>
                  )}
                  {["paused", "failed"].includes(r.status) && (
                    <button className="text-xs text-blue-600 hover:underline" onClick={() => act(r.id, "resume")}>Resume</button>
                  )}
                  <Link href={`/campaigns/${r.id}`} className="text-xs text-slate-600 hover:underline">Open</Link>
                  <button className="text-xs text-red-600 hover:underline" onClick={() => act(r.id, "delete")}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
