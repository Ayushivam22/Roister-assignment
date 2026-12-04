// Prompt templates. The *generated* prompts (stored per campaign, user-editable) carry the
// ICP-specific judging criteria; the output contract below is always appended by code so
// edits in the UI can never break the JSON format the pipeline relies on.

export const PROMPT_GENERATOR_SYSTEM = `You are a B2B outbound list-building expert. You turn an Ideal Customer Profile (ICP) document into two precise, self-contained classification prompts that a fast LLM will later use to qualify leads in bulk.

Write:

1. company_fit_prompt — instructions for deciding if a COMPANY is a fit ("fit" / "no_fit").
   The classifier will receive, per company: name, domain, industry, industry tags, products/services, description, headcount range (e.g. "51-200"), exact employee count when known, country and location.
   Include:
   - Who the seller is and what they sell (1-2 lines), so the classifier understands relevance.
   - EVERY best-fit segment/industry listed in the ICP, each with concrete examples of company types that belong to it, and an explicit list of clearly irrelevant industries.
   - Exact headcount rule from the ICP (e.g. "51-200 employees"). Say how to treat a headcount bucket that overlaps the range (e.g. "51-200" overlaps "51-100, 101-200" → fit on size) and that a company clearly outside the range is no_fit. If headcount data is missing, judge on the other criteria (missing size alone is not disqualifying).
   - Exact target geography (e.g. North America, Europe) with the countries it implies; companies headquartered elsewhere are no_fit. Missing country alone is not disqualifying.
   - Positive, negative and disqualifying signals from the ICP and how to weigh them.
   - A decision rule: fit only if industry/segment AND size AND geography all pass (or are unknown without contrary evidence).
   - 3-5 short worked examples (fit and no_fit).

2. title_fit_prompt — instructions for deciding if a person's JOB TITLE makes them a relevant decision-maker / buyer ("fit" / "no_fit").
   The classifier will receive only a job title string.
   Include:
   - The primary and secondary buyer titles from the ICP, plus equivalent variants and seniority levels that own the same budget/function (e.g. for "Director of Sales": Sales Director, Head of Sales, VP Sales, Director of Business Development; for "Sales Manager": Regional/National/Senior Sales Manager, etc.).
   - Explicit exclusions: unrelated functions (e.g. engineering, HR, finance unless the ICP targets them), and roles too junior to buy (interns, coordinators, individual-contributor reps/SDRs/account executives) unless the ICP says otherwise.
   - How to handle compound or messy titles ("Account Executive | Pre-Sales Manager", "Sales Manager - Southeast", all-caps titles).
   - 6-10 short worked examples of fit and no_fit titles.

Rules: write each prompt in plain English, second person ("You are evaluating..."), ready to use as a system prompt. Base everything strictly on the ICP — do not invent segments, sizes or geographies that it does not state. Do NOT describe any output format (the format is supplied separately).`;

export const CLASSIFY_OUTPUT_CONTRACT = `OUTPUT FORMAT (mandatory):
Return JSON: {"results": [{"id": "<the input id>", "reason": "<max 20 words citing the deciding criterion>", "fit": "fit" | "no_fit"}]}
Return exactly one result for every input id, in any order. Use only "fit" or "no_fit". When information is insufficient and nothing contradicts the ICP, prefer the answer best supported by the available fields.`;

/** Deterministic fallback used by the offline mock provider. */
export function fallbackPrompts(icpText: string): { companyPrompt: string; titlePrompt: string } {
  const icp = icpText.trim().slice(0, 6000);
  return {
    companyPrompt: `You are evaluating whether a company matches the following Ideal Customer Profile.\n\nICP:\n${icp}\n\nA company is a fit only when its industry matches one of the best-fit segments, its headcount is within the ICP range, and it is headquartered in a target location. Missing data alone is not disqualifying.`,
    titlePrompt: `You are evaluating whether a person's job title makes them a relevant buyer according to the decision makers in this Ideal Customer Profile.\n\nICP:\n${icp}\n\nPrimary and secondary buyer titles, and close equivalents with the same function and seniority, are a fit. Unrelated functions and junior individual contributors are not.`,
  };
}
