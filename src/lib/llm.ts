import { GoogleGenAI, Type, type Schema } from "@google/genai";
import {
  CLASSIFY_OUTPUT_CONTRACT,
  PROMPT_GENERATOR_SYSTEM,
  fallbackPrompts,
} from "./prompts";

export type Fit = "fit" | "no_fit";
export interface Classification {
  id: string;
  fit: Fit;
  reason: string;
}

const provider = () => (process.env.LLM_PROVIDER ?? "gemini").toLowerCase();
const fastModel = () => process.env.GEMINI_MODEL_FAST || "gemini-2.5-flash";
const smartModel = () => process.env.GEMINI_MODEL_SMART || fastModel();

let client: GoogleGenAI | null = null;
function gemini(): GoogleGenAI {
  if (!process.env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is not set");
  client ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  return client;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function isRetryable(err: unknown): boolean {
  const e = err as { status?: number; code?: number; message?: string };
  const status = e?.status ?? e?.code;
  if (status && [408, 429, 500, 502, 503, 504].includes(Number(status))) return true;
  const msg = String(e?.message ?? err);
  return /429|RESOURCE_EXHAUSTED|UNAVAILABLE|overloaded|timeout|ECONNRESET|fetch failed|503|500|INTERNAL|JSON/i.test(
    msg,
  );
}

async function withRetry<T>(fn: () => Promise<T>, label: string, tries = 6): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (!isRetryable(err) || i === tries - 1) break;
      const delay = Math.min(30_000, 1000 * 2 ** i) + Math.random() * 500;
      console.warn(`[llm] ${label} failed (attempt ${i + 1}): ${String((err as Error)?.message ?? err).slice(0, 200)} — retrying in ${Math.round(delay)}ms`);
      await sleep(delay);
    }
  }
  throw lastErr;
}

function thinkingConfig(model: string) {
  // Classification is simple; disable "thinking" on 2.5 Flash models for speed/cost.
  if (/2\.5-flash/.test(model)) return { thinkingConfig: { thinkingBudget: 0 } };
  return {};
}

async function generateJson<T>(opts: {
  model: string;
  system: string;
  user: string;
  schema: Schema;
  label: string;
  temperature?: number;
}): Promise<T> {
  return withRetry(async () => {
    const res = await gemini().models.generateContent({
      model: opts.model,
      contents: opts.user,
      config: {
        systemInstruction: opts.system,
        responseMimeType: "application/json",
        responseSchema: opts.schema,
        temperature: opts.temperature ?? 0,
        ...thinkingConfig(opts.model),
      },
    });
    const text = res.text;
    if (!text) throw new Error("Empty JSON response from model");
    return JSON.parse(text) as T;
  }, opts.label);
}

// ---------------------------------------------------------------------------
// Prompt generation
// ---------------------------------------------------------------------------

export async function generateFitPrompts(
  icpText: string,
): Promise<{ companyPrompt: string; titlePrompt: string }> {
  if (provider() === "mock") return fallbackPrompts(icpText);
  const out = await generateJson<{ company_fit_prompt: string; title_fit_prompt: string }>({
    model: smartModel(),
    system: PROMPT_GENERATOR_SYSTEM,
    user: `ICP DOCUMENT:\n"""\n${icpText.slice(0, 30_000)}\n"""`,
    schema: {
      type: Type.OBJECT,
      properties: {
        company_fit_prompt: { type: Type.STRING },
        title_fit_prompt: { type: Type.STRING },
      },
      required: ["company_fit_prompt", "title_fit_prompt"],
    },
    label: "generate-prompts",
    temperature: 0.2,
  });
  return { companyPrompt: out.company_fit_prompt.trim(), titlePrompt: out.title_fit_prompt.trim() };
}

// ---------------------------------------------------------------------------
// Batch classification
// ---------------------------------------------------------------------------

const CLASSIFY_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    results: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          fit: { type: Type.STRING, enum: ["fit", "no_fit"] },
          reason: { type: Type.STRING },
        },
        required: ["id", "fit", "reason"],
        propertyOrdering: ["id", "reason", "fit"],
      },
    },
  },
  required: ["results"],
};

export async function classifyBatch(
  kind: "company" | "title",
  prompt: string,
  items: Array<{ id: string } & Record<string, unknown>>,
): Promise<Classification[]> {
  if (provider() === "mock") {
    const delay = Number(process.env.MOCK_LLM_DELAY_MS ?? 0);
    if (delay) await sleep(delay);
    return mockClassify(kind, items);
  }
  const noun = kind === "company" ? "companies" : "job titles";
  const out = await generateJson<{ results: Classification[] }>({
    model: fastModel(),
    system: `${prompt}\n\n${CLASSIFY_OUTPUT_CONTRACT}`,
    user: `Classify each of the following ${items.length} ${noun}. Return exactly one result per id.\n\n${JSON.stringify(items)}`,
    schema: CLASSIFY_SCHEMA,
    label: `classify-${kind}`,
  });
  const valid = new Set(items.map((i) => i.id));
  return (out.results ?? [])
    .filter((r) => valid.has(r.id) && (r.fit === "fit" || r.fit === "no_fit"))
    .map((r) => ({ id: r.id, fit: r.fit, reason: String(r.reason ?? "").slice(0, 500) }));
}

// ---------------------------------------------------------------------------
// Offline mock (LLM_PROVIDER=mock) — deterministic heuristics for local dev / load tests
// ---------------------------------------------------------------------------

function mockClassify(
  kind: "company" | "title",
  items: Array<{ id: string } & Record<string, unknown>>,
): Classification[] {
  return items.map((it) => {
    if (kind === "title") {
      const t = String(it.title ?? "").toLowerCase();
      const ok =
        /(chief marketing|cmo|vp|vice president|director|head|manager)/.test(t) &&
        /(sales|marketing|strategy|growth|revenue|business development)/.test(t) &&
        !/engineer/.test(t);
      return { id: it.id, fit: ok ? "fit" : "no_fit", reason: "mock title heuristic" };
    }
    const hc = String(it.employee_count ?? "");
    const size = Number(it.size ?? NaN);
    const sizeOk = /^(51-200|51-100|101-200)$/.test(hc) || (size >= 51 && size <= 200);
    const country = String(it.country ?? "").toLowerCase();
    const geoOk = !country || /united states|canada|mexico|kingdom|germany|france|spain|ireland|netherlands|ital|sweden|europe/.test(country);
    const ok = sizeOk && geoOk;
    return { id: it.id, fit: ok ? "fit" : "no_fit", reason: "mock company heuristic" };
  });
}
