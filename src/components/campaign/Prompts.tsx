"use client";

import { useEffect, useState } from "react";
import { api } from "@/components/ui";
import type { Campaign } from "./types";

export function Prompts({ c, onChange }: { c: Campaign; onChange: () => void }) {
  const [company, setCompany] = useState(c.company_prompt ?? "");
  const [title, setTitle] = useState(c.title_prompt ?? "");
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // pick up prompts once generated, unless the user is editing
  useEffect(() => {
    if (!dirty) {
      setCompany(c.company_prompt ?? "");
      setTitle(c.title_prompt ?? "");
    }
  }, [c.company_prompt, c.title_prompt, dirty]);

  const locked = c.status === "running" || c.status === "queued";
  const generating = !c.company_prompt && ["draft", "queued", "running"].includes(c.status);

  async function save(): Promise<boolean> {
    setMsg(null);
    try {
      await api(`/api/campaigns/${c.id}/prompts`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyPrompt: company, titlePrompt: title }),
      });
      setDirty(false);
      setMsg({ ok: true, text: "Prompts saved." });
      onChange();
      return true;
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
      return false;
    }
  }

  async function run(action: "approve" | "rerun") {
    setBusy(true);
    try {
      if (dirty && !(await save())) return;
      if (action === "rerun" && !window.confirm("Re-run company and title fit with these prompts? Current fit results will be replaced.")) return;
      await api(`/api/campaigns/${c.id}/${action}`, { method: "POST" });
      setMsg({ ok: true, text: action === "approve" ? "Qualification started." : "Re-run queued." });
      onChange();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  if (generating) {
    return <div className="card p-10 text-center text-slate-500">Prompts are generated from the ICP right after cleaning. Check back in a moment…</div>;
  }

  const box = (label: string, value: string, set: (v: string) => void) => (
    <div className="card p-5">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="font-semibold">{label}</h3>
        <button className="text-xs text-slate-500 hover:text-slate-800" onClick={() => navigator.clipboard.writeText(value)} title="Copy">
          ⧉ Copy
        </button>
      </div>
      <textarea
        className="input min-h-[320px] font-mono text-xs leading-relaxed"
        value={value}
        disabled={locked}
        onChange={(e) => {
          set(e.target.value);
          setDirty(true);
        }}
      />
    </div>
  );

  return (
    <div className="space-y-5">
      {c.status === "awaiting_review" && (
        <div className="rounded-xl border border-violet-200 bg-violet-50 px-5 py-4 text-sm text-violet-900">
          These prompts were generated from your ICP. Review and edit them, then start qualification.
        </div>
      )}
      {locked && <div className="rounded-lg bg-slate-100 px-4 py-2 text-sm text-slate-600">Prompts are read-only while the campaign is processing. Pause it to edit.</div>}
      {box("Company-Fit Prompt", company, setCompany)}
      {box("Title-Fit Prompt", title, setTitle)}
      <p className="text-xs text-slate-500">
        The output format (JSON with fit / no_fit and a reason) is appended automatically, so edits here cannot break parsing.
      </p>
      {msg && <div className={`rounded-lg px-4 py-2 text-sm ${msg.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>{msg.text}</div>}
      <div className="flex flex-wrap justify-end gap-2">
        <button className="btn-secondary" disabled={locked || !dirty || busy} onClick={save}>Save prompts</button>
        {c.status === "awaiting_review" ? (
          <button className="btn-primary" disabled={busy} onClick={() => run("approve")}>Start qualification →</button>
        ) : (
          <button className="btn-primary" disabled={locked || busy || ["clean", "import", "prompts"].includes(c.stage)} onClick={() => run("rerun")}>
            Re-run fit with these prompts
          </button>
        )}
      </div>
    </div>
  );
}
