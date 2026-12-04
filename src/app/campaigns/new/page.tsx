"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import Papa from "papaparse";
import { useRef, useState } from "react";
import { api } from "@/components/ui";

const CHUNK_BYTES = 1024 * 1024; // ~1 MB of CSV text per upload request

function Dropzone(props: {
  label: string;
  hint: string;
  accept: string;
  file: File | null;
  onFile: (f: File | null) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div>
      <div className="label">{props.label}</div>
      <div
        onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const f = e.dataTransfer.files?.[0];
          if (f) props.onFile(f);
        }}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-8 text-center transition ${
          over ? "border-blue-500 bg-blue-50" : "border-slate-300 bg-slate-50 hover:border-slate-400"
        }`}
      >
        <div className="text-2xl text-slate-400">⇪</div>
        {props.file ? (
          <div className="mt-2 text-sm">
            <span className="font-medium">{props.file.name}</span>{" "}
            <span className="text-slate-500">({(props.file.size / 1024).toFixed(0)} KB)</span>
          </div>
        ) : (
          <div className="mt-2 text-sm text-slate-600">
            Drag and drop your file here, or <span className="text-blue-600 underline">choose file</span>
          </div>
        )}
        <div className="mt-1 text-xs text-slate-400">{props.hint}</div>
        <input
          ref={input}
          type="file"
          accept={props.accept}
          className="hidden"
          onChange={(e) => props.onFile(e.target.files?.[0] ?? null)}
        />
      </div>
    </div>
  );
}

async function postWithRetry(url: string, body: unknown, tries = 4) {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await api(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 500 * 2 ** i));
    }
  }
  throw last;
}

export default function NewCampaign() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [csv, setCsv] = useState<File | null>(null);
  const [icp, setIcp] = useState<File | null>(null);
  const [autoStart, setAutoStart] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ label: string; pct: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function readHeaders(file: File): Promise<string[]> {
    return new Promise((resolve, reject) =>
      Papa.parse<Record<string, string>>(file, {
        header: true,
        preview: 1,
        complete: (r) => resolve((r.meta.fields ?? []).map((f) => f.replace(/^﻿/, ""))),
        error: reject,
      }),
    );
  }

  /** Stream-parse the CSV in the browser and upload it in ~1 MB chunks (constant memory, any file size). */
  function uploadCsv(id: string, file: File): Promise<{ rows: number; errors: number }> {
    let rowNum = 1;
    let total = 0;
    let errors = 0;
    return new Promise((resolve, reject) => {
      Papa.parse<Record<string, string>>(file, {
        header: true,
        skipEmptyLines: "greedy",
        chunkSize: CHUNK_BYTES,
        chunk: (results, parser) => {
          parser.pause();
          const bad = new Map<number, string>();
          for (const e of results.errors) if (e.row !== undefined && e.row !== null) bad.set(e.row, `${e.code}: ${e.message}`);
          const rows = results.data.map((r, i) => (bad.has(i) ? null : r));
          const errs = [...bad.entries()].map(([i, message]) => ({
            row: rowNum + i,
            message,
            raw: JSON.stringify(results.data[i] ?? ""),
          }));
          const startRow = rowNum;
          rowNum += rows.length;
          total += rows.length - errs.length;
          errors += errs.length;
          postWithRetry(`/api/campaigns/${id}/leads`, { startRow, rows, errors: errs })
            .then(() => {
              setProgress({
                label: `Uploading leads… ${total.toLocaleString()} rows`,
                pct: Math.min(99, Math.round((results.meta.cursor / file.size) * 100)),
              });
              parser.resume();
            })
            .catch((e) => {
              parser.abort();
              reject(e);
            });
        },
        complete: () => resolve({ rows: total, errors }),
        error: (e) => reject(e),
      });
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    if (!name.trim()) return setErr("Enter a campaign name");
    if (!csv) return setErr("Upload a leads CSV");
    if (!icp) return setErr("Upload an ICP PDF");
    setBusy(true);
    try {
      setProgress({ label: "Creating campaign…", pct: 2 });
      const headers = await readHeaders(csv);
      if (!headers.some((h) => /email/i.test(h))) throw new Error("The CSV has no Email column");
      const { id } = await api<{ id: string }>("/api/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, autoStart, csvFilename: csv.name, headers }),
      });

      setProgress({ label: "Reading ICP…", pct: 4 });
      const fd = new FormData();
      fd.append("file", icp);
      await api(`/api/campaigns/${id}/icp`, { method: "POST", body: fd });

      const { rows } = await uploadCsv(id, csv);
      if (!rows) throw new Error("No rows could be imported from the CSV");

      setProgress({ label: "Starting processing…", pct: 100 });
      await api(`/api/campaigns/${id}/start`, { method: "POST" });
      router.push(`/campaigns/${id}`);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
      setProgress(null);
    }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <Link href="/" className="text-sm text-slate-500 hover:text-slate-800">← Campaigns</Link>
      <h1 className="mt-2 mb-6 text-2xl font-semibold">Create Campaign</h1>
      <form onSubmit={submit} className="card space-y-6 p-6">
        <div>
          <label className="label" htmlFor="name">Campaign Name</label>
          <input id="name" className="input" placeholder="e.g. Honeybadger – Tech Companies" value={name} onChange={(e) => setName(e.target.value)} disabled={busy} />
        </div>
        <Dropzone label="Upload Leads CSV" hint="CSV (tens of thousands of rows supported)" accept=".csv,text/csv" file={csv} onFile={setCsv} />
        <Dropzone label="Upload ICP (PDF)" hint="PDF (ICP / Targeting Definition)" accept=".pdf,application/pdf,.txt,.md" file={icp} onFile={setIcp} />
        <label className="flex items-start gap-2 text-sm text-slate-600">
          <input type="checkbox" className="mt-0.5" checked={autoStart} onChange={(e) => setAutoStart(e.target.checked)} disabled={busy} />
          <span>
            Skip prompt review: run company and title fit right after the prompts are generated.
            <span className="block text-xs text-slate-400">If unchecked, processing pauses so you can review and edit the generated prompts first.</span>
          </span>
        </label>

        {progress && (
          <div>
            <div className="mb-1 flex justify-between text-xs text-slate-500">
              <span>{progress.label}</span>
              <span>{progress.pct}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full bg-blue-600 transition-all" style={{ width: `${progress.pct}%` }} />
            </div>
          </div>
        )}
        {err && <div className="rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700">{err}</div>}

        <div className="flex justify-end gap-2">
          <Link href="/" className="btn-secondary">Cancel</Link>
          <button type="submit" className="btn-primary" disabled={busy}>{busy ? "Working…" : "Create Campaign"}</button>
        </div>
      </form>
    </div>
  );
}
