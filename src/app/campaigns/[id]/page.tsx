"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Files } from "@/components/campaign/Files";
import { Leads } from "@/components/campaign/Leads";
import { Overview } from "@/components/campaign/Overview";
import { Prompts } from "@/components/campaign/Prompts";
import type { Campaign } from "@/components/campaign/types";
import { api, StatusBadge } from "@/components/ui";

const TABS = ["Overview", "Prompts", "Files", "Leads"] as const;
type Tab = (typeof TABS)[number];

export default function CampaignPage() {
  const { id } = useParams<{ id: string }>();
  const [c, setC] = useState<Campaign | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("Overview");
  const [initialTabSet, setInitialTabSet] = useState(false);

  const load = useCallback(async () => {
    try {
      setC(await api<Campaign>(`/api/campaigns/${id}`));
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  // poll quickly while work is in flight
  const active = c && ["queued", "running"].includes(c.status);
  useEffect(() => {
    const t = setInterval(load, active ? 2000 : 15000);
    return () => clearInterval(t);
  }, [load, active]);

  useEffect(() => {
    if (c && !initialTabSet) {
      if (c.status === "awaiting_review") setTab("Prompts");
      setInitialTabSet(true);
    }
  }, [c, initialTabSet]);

  async function act(action: string) {
    try {
      await api(`/api/campaigns/${id}/${action}`, { method: "POST" });
      load();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  if (!c) {
    return <div className="mx-auto max-w-6xl py-20 text-center text-slate-400">{err ?? "Loading…"}</div>;
  }

  return (
    <div className="mx-auto max-w-6xl">
      <Link href="/" className="text-sm text-slate-500 hover:text-slate-800">← Campaigns</Link>
      <div className="mt-2 mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{c.name}</h1>
        <StatusBadge status={c.status} />
        <div className="ml-auto flex gap-2">
          {["queued", "running"].includes(c.status) && <button className="btn-secondary" onClick={() => act("pause")}>❚❚ Pause</button>}
          {["paused", "failed"].includes(c.status) && <button className="btn-primary" onClick={() => act("resume")}>▶ Resume</button>}
          {c.status === "awaiting_review" && <button className="btn-primary" onClick={() => setTab("Prompts")}>Review prompts →</button>}
          {c.status === "completed" && <a className="btn-primary" href={`/api/campaigns/${c.id}/export`}>⤓ Export CSV</a>}
        </div>
      </div>

      {c.status === "failed" && c.error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <b>Processing failed:</b> {c.error}
          <div className="mt-1 text-xs text-red-600">Resume continues from the last completed batch.</div>
        </div>
      )}
      {c.status === "queued" && !c.worker_active && (
        <div className="mb-4 rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-800">Queued — waiting for a worker to pick this campaign up.</div>
      )}
      {err && <div className="mb-4 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700">{err}</div>}

      <div className="mb-5 flex gap-6 border-b border-slate-200">
        {TABS.map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`-mb-px border-b-2 px-1 pb-2.5 text-sm font-medium transition ${
              tab === t ? "border-blue-600 text-blue-700" : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === "Overview" && <Overview c={c} />}
      {tab === "Prompts" && <Prompts c={c} onChange={load} />}
      {tab === "Files" && <Files c={c} />}
      {tab === "Leads" && <Leads c={c} />}
    </div>
  );
}
