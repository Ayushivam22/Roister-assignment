# roister — Lead List Qualification

A web app that takes a raw leads CSV and an ICP PDF, then produces a clean, qualified outbound list:

**Create campaign → upload CSV + ICP → preprocessing → LLM-generated (editable) prompts → company fit → title fit → post-fit data checks → saved final list → CSV export**

Stack: TypeScript · Next.js 15 (App Router, React 19, Tailwind) · Node.js worker · PostgreSQL (Neon) · Google Gemini.

---

## Architecture

```
 Browser ──(Papaparse streaming, ~1 MB chunks)──► Next.js API routes ──► Postgres (Neon)
    ▲                                                                        ▲
    └── polls /api/campaigns/:id every 2s (stats computed live in SQL)       │
                                                                             │
 Worker process (src/worker) ── claims campaigns with a lease ──────────────┘
    clean (SQL) → prompts (Gemini) → company fit (Gemini, batched) → title fit (Gemini, batched)
    → post-fit checks (TS rules, chunked) → finalize
```

| Piece | Where |
|---|---|
| Schema (campaigns, leads, companies, titles, import_errors) | `db/schema.sql` |
| Import / bulk insert | `src/lib/importer.ts`, `POST /api/campaigns/:id/leads` |
| Cleaning + email / domain / name rules | `src/lib/rules.ts` (unit-tested in `src/lib/rules.test.ts`) |
| Prompt generation + batch classification | `src/lib/llm.ts`, `src/lib/prompts.ts` |
| Pipeline stages | `src/worker/pipeline.ts` |
| Job claiming, lease, heartbeat, pause detection | `src/worker/runner.ts` |
| UI (dashboard, create, overview / prompts / files / leads tabs) | `src/app`, `src/components` |

### Pipeline

1. **Import.** The browser stream-parses the CSV with Papaparse and uploads ~1 MB chunks. Each chunk is one multi-row `INSERT … SELECT FROM unnest(...)`. Rows the parser cannot read are recorded in `import_errors`, and the import continues. Re-sending a chunk is a no-op because of `UNIQUE(campaign_id, row_num)`, so failed uploads are retried safely. The ICP PDF's text is extracted on the server with `unpdf`.
2. **Preprocessing.** Three set-based SQL updates:
   - Blank email.
   - Malformed email (validated at import).
   - Duplicate email: compared after trim and lowercase. The first occurrence is kept and later ones are dropped (`row_number()` window).
3. **Prompt generation.** One Gemini call turns the ICP into a **company-fit prompt** and a **title-fit prompt**. These are stored on the campaign and are **editable** in the Prompts tab.
   - By default the campaign pauses in `awaiting_review` so you can edit them, then you click **Start qualification**.
   - A checkbox at creation skips the review.
   - **Re-run fit with these prompts** re-scores an existing campaign.
   - The JSON output contract is appended by code, so prompt edits can never break parsing.
4. **Company fit.** Decided **once per unique company**, keyed by website domain, then name, then email domain. The result is propagated to all of that company's leads.
   - Companies go to Gemini in batches of 25 with structured JSON output (`fit | no_fit` plus a reason), 5 calls in parallel.
   - Calls are retried with exponential backoff on 429 and 5xx errors.
   - The model sees every non-empty `Company …` column: industry, tags, products, description, headcount, size, location, and more.
5. **Title fit.** Only for leads whose company is a fit. Decided **once per unique normalized title**, in batches of 50.
6. **Post-fit data checks** (`src/lib/rules.ts`):
   - **Personal email.** Gmail, Yahoo, Outlook, iCloud, Proton and the other providers from the spec are dropped, unless the company domain *is* that provider.
   - **Domain match.** The email domain must belong to the company. Equal registrable roots count as a match, so different TLDs are allowed (`acme.io` and `acme.com`), using the public-suffix list (`tldts`). So do hyphen and affix variants (`sys-int.com` and `sysint.com`, `acmehq.com` and `acme.com`). If neither a website nor a company name is known, the lead is kept.
   - **First name.** Removes Dr/Prof/Professor/Mr/Mrs/Ms/Miss/Sir (with or without a period), emoji and symbols. If something was removed and more than one word is left, only the first word is kept: `Dr. Mary Ann` becomes `Mary`, while `Jane Smith` stays `Jane Smith`.
   - **Company name.** Strips legal suffixes (Inc, LLC, Ltd, Pte Ltd, Co Ltd, LLP, Corp, GmbH, PLC, …), even with commas or periods. Cuts taglines (` - Powered by AI`) and resolves parentheticals: `TFWW, Inc (TForce Worldwide)` becomes `TForce Worldwide`.
7. **Final list.** A lead is `qualified` when company fit is `fit`, title fit is `fit`, and all checks pass. The list is stored in Postgres along with the prompts that produced it. The **Export CSV** button streams it out with the original columns, cleaned names, and the fit reasons. **All leads** exports everything with fit results and drop reasons.

The **Overview** tab shows a live stepper, a progress bar, and a processing breakdown. The breakdown covers total imported, blank, malformed and duplicate drops, leads remaining after preprocessing, company fit/no-fit, title fit/no-fit, personal-email and domain-mismatch drops, final qualified leads, and import errors.

## How it handles large datasets

- **The browser never sends the whole file.** It streams the CSV in chunks, so a file with tens of thousands of rows uses constant memory on the server, and no request comes near body-size limits.
- **Bulk SQL everywhere.** Inserts use `unnest` arrays. Cleaning, de-duplication and fit propagation are single set-based `UPDATE`s, and stats are a single `COUNT(*) FILTER (…)` aggregate. Nothing loops row by row in JavaScript except the post-fit rules, which run in chunks of 2,000.
- **The number of LLM calls scales with unique companies and titles, not with leads.** Company fit runs once per unique company and title fit once per unique title, with 25 or 50 items per call and 5 calls in parallel. In the sample, 337 leads become 147 companies and 71 titles, which is about 8 company calls and 2 title calls.
- **Long jobs run in a separate worker process**, outside the request/response cycle. The UI only polls status.
- **Stop, resume and recovery.** Every stage is idempotent and only processes rows that are not finished yet: `companies.fit IS NULL`, `NOT post_checked`, and so on.
  - **Pause** stops the worker at the next batch boundary. **Resume** continues from there.
  - Workers hold a heartbeat **lease** on a campaign. If a worker crashes, the lease expires (90 s) and any worker picks the campaign up from the **last completed batch**.
  - `FOR UPDATE SKIP LOCKED` means you can run several workers.
- **Exports stream from a Postgres cursor** (`pg-query-stream`) with backpressure, so memory stays constant for any list size.

Measured locally with a 20,000-row CSV (`npm run gen:big`) using the offline mock classifier:
- Import takes about 2 s.
- The full pipeline, excluding LLM time, takes about 2 s.
- A worker killed with `kill -9` mid-run was resumed by a second worker and produced identical results.

With Gemini the job is dominated by LLM latency. That is about (unique companies ÷ 25) calls, run 5 at a time.

---

## Running locally

Requirements: Node 20+, a Postgres database (a free [Neon](https://neon.tech) project works), and a [Gemini API key](https://aistudio.google.com/apikey).

```bash
npm install
cp .env.example .env        # set DATABASE_URL and GEMINI_API_KEY
npm run db:migrate          # creates tables (idempotent; also runs automatically on start)

# terminal 1 — web app on http://localhost:3000
npm run dev
# terminal 2 — background worker
npm run worker
```

To run everything in one process instead, set `RUN_WORKER_IN_WEB=true` in `.env`; the worker then starts inside the Next.js server.

Other scripts:

```bash
npm test                                  # unit tests for all cleaning/validation rules
npm run gen:big -- data/leads.csv data/big.csv 20000   # synthetic large CSV
npm run smoke -- data/leads.csv data/icp.pdf          # headless end-to-end run (LLM_PROVIDER=mock works offline)
```

## Deployment (Railway)

1. Push this repo to GitHub and create a Railway project from it.
2. **Single service (simplest).** Set these variables: `DATABASE_URL` (Neon), `GEMINI_API_KEY`, and `RUN_WORKER_IN_WEB=true`. `railway.json` sets the build command (`npm run build`) and the start command (`npm start`, which runs the migration and then `next start`).
3. **Optional: separate worker.** Add a second service from the same repo with start command `npm run worker` and the same variables, and set `RUN_WORKER_IN_WEB=false` on the web service. Add more worker replicas to process several campaigns in parallel.
4. Generate a public domain for the web service.

The app needs no other infrastructure. Any Node host that keeps a process running (Render, Fly.io, a VM) works the same way. Serverless-only hosts are not suitable for the worker.

## Assumptions

- **Duplicates.** The first occurrence of an email is kept and later rows are dropped.
- **Valid email.** One `@`, no whitespace, and a dotted domain with a TLD of at least 2 letters, so `a@b` is malformed.
- **Company identity.** The company is identified by its website domain, falling back to the cleaned name and then the email domain. All leads of a company share one fit decision.
- **Missing data.** If headcount or country is missing, that alone does not disqualify a company; the prompt tells the model to judge from the other fields.
- **Personal-email exception.** It applies only when the company's own domain is the provider (for example `jamie@gmail.com` at `gmail.com`).
