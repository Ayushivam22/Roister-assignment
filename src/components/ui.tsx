"use client";

const STATUS_STYLES: Record<string, string> = {
  draft: "bg-slate-100 text-slate-600",
  queued: "bg-amber-50 text-amber-700",
  running: "bg-blue-50 text-blue-700",
  awaiting_review: "bg-violet-50 text-violet-700",
  paused: "bg-orange-50 text-orange-700",
  completed: "bg-green-50 text-green-700",
  failed: "bg-red-50 text-red-700",
};
const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  queued: "Queued",
  running: "Processing",
  awaiting_review: "Review prompts",
  paused: "Paused",
  completed: "Completed",
  failed: "Failed",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLES[status] ?? "bg-slate-100"}`}>
      {status === "running" && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-blue-600" />}
      {STATUS_LABEL[status] ?? status}
    </span>
  );
}

export function FitBadge({ value, reason }: { value: string | null; reason?: string | null }) {
  if (!value) return <span className="text-slate-300">—</span>;
  const fit = value === "fit";
  return (
    <span
      title={reason ?? undefined}
      className={`inline-flex cursor-help rounded-full px-2 py-0.5 text-xs font-medium ${fit ? "bg-green-50 text-green-700" : "bg-red-50 text-red-600"}`}
    >
      {fit ? "Fit" : "No fit"}
    </span>
  );
}

export function Stat({ label, value, tone }: { label: string; value: number | string | null | undefined; tone?: "green" | "red" }) {
  const toneCls = tone === "green" ? "bg-green-50 border-green-200" : tone === "red" ? "bg-red-50/50 border-red-100" : "";
  return (
    <div className={`card px-4 py-3 ${toneCls}`}>
      <div className="text-xs text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">
        {value === null || value === undefined ? "—" : typeof value === "number" ? value.toLocaleString() : value}
      </div>
    </div>
  );
}

export const fmtDate = (d: string | null | undefined) =>
  d ? new Date(d).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "—";

export async function api<T = any>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data as T;
}
