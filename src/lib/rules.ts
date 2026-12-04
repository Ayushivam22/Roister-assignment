import { parse as parseDomain } from "tldts";

// ---------------------------------------------------------------------------
// Email
// ---------------------------------------------------------------------------

export function normalizeEmail(raw: string | null | undefined): string {
  return (raw ?? "").trim().toLowerCase();
}

// local@domain.tld — no whitespace, exactly one @, a dotted domain with a 2+ letter TLD,
// no leading/trailing/double dots in the domain.
const EMAIL_RE =
  /^[a-z0-9!#$%&'*+/=?^_`{|}~.-]+@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i;

export function isValidEmail(email: string): boolean {
  if (!email || email.length > 254) return false;
  if (!EMAIL_RE.test(email)) return false;
  const local = email.slice(0, email.lastIndexOf("@"));
  if (local.startsWith(".") || local.endsWith(".") || local.includes("..")) return false;
  return true;
}

export function emailDomain(email: string): string {
  const at = email.lastIndexOf("@");
  return at === -1 ? "" : email.slice(at + 1).toLowerCase();
}

// ---------------------------------------------------------------------------
// Domains
// ---------------------------------------------------------------------------

/** "http://www.Acme.com/about?x=1" -> "acme.com" (registrable domain when possible). */
export function domainFromWebsite(website: string | null | undefined): string {
  let w = (website ?? "").trim().toLowerCase();
  if (!w) return "";
  w = w.replace(/^[a-z]+:\/\//, "").replace(/^\/\//, "");
  w = w.split(/[/?#\s]/)[0].replace(/:\d+$/, "").replace(/^www\d*\./, "");
  if (!w.includes(".")) return "";
  const p = parseDomain(w);
  return p.domain ?? w;
}

/** Registrable domain without public suffix: "mail.acme.co.uk" -> "acme". */
export function domainRoot(domain: string): string {
  if (!domain) return "";
  const p = parseDomain(domain);
  return (p.domainWithoutSuffix ?? domain.split(".")[0]).toLowerCase();
}

export const PERSONAL_EMAIL_PROVIDERS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "ymail.com",
  "hotmail.com",
  "outlook.com",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "aol.com",
  "protonmail.com",
  "proton.me",
]);

export function isPersonalEmailDomain(domain: string): boolean {
  return PERSONAL_EMAIL_PROVIDERS.has(domain.toLowerCase());
}

// Common affixes companies add to their mail / web domains (acmehq.com, getacme.io ...)
const DOMAIN_AFFIXES = [
  "inc", "corp", "llc", "ltd", "group", "hq", "team", "global", "usa", "us", "intl",
  "online", "app", "apps", "get", "try", "use", "the", "mail", "co", "tech", "solutions",
];

function stripAffixes(root: string): string {
  let r = root.replace(/[^a-z0-9]/g, "");
  let changed = true;
  while (changed) {
    changed = false;
    for (const a of DOMAIN_AFFIXES) {
      if (r.length - a.length >= 3 && r.endsWith(a)) {
        r = r.slice(0, -a.length);
        changed = true;
      } else if (r.length - a.length >= 3 && r.startsWith(a)) {
        r = r.slice(a.length);
        changed = true;
      }
    }
  }
  return r;
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * Does the email domain plausibly belong to the company?
 * - exact match or same registrable root with a different TLD (acme.io vs acme.com)
 * - hyphen/affix variations (sys-int.com vs sysint.com, acmehq.com vs acme.com)
 * - email root equals the company-name slug (when no website is known)
 */
export function emailDomainMatchesCompany(
  emailDom: string,
  companyDomain: string,
  companyName = "",
): boolean {
  if (!emailDom) return false;
  if (!companyDomain && !companyName) return true; // nothing to verify against
  if (companyDomain && emailDom === companyDomain) return true;

  const eRoot = slug(domainRoot(emailDom));
  const candidates: string[] = [];
  if (companyDomain) candidates.push(slug(domainRoot(companyDomain)));
  const nameSlug = slug(cleanCompanyName(companyName));
  if (nameSlug.length >= 3) candidates.push(nameSlug);

  for (const c of candidates) {
    if (!c) continue;
    if (eRoot === c) return true;
    const a = stripAffixes(eRoot);
    const b = stripAffixes(c);
    if (a === b) return true;
    const [short, long] = a.length <= b.length ? [a, b] : [b, a];
    if (short.length >= 3 && long.includes(short)) return true;
  }
  return false;
}

export type PostCheckResult =
  | { ok: true }
  | { ok: false; reason: "personal_email" | "domain_mismatch" };

export function postFitEmailCheck(
  email: string,
  companyDomain: string,
  companyName = "",
): PostCheckResult {
  const dom = emailDomain(normalizeEmail(email));
  if (isPersonalEmailDomain(dom) && dom !== companyDomain) {
    return { ok: false, reason: "personal_email" };
  }
  if (!emailDomainMatchesCompany(dom, companyDomain, companyName)) {
    return { ok: false, reason: "domain_mismatch" };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Name cleaning
// ---------------------------------------------------------------------------

const PREFIX_RE = /^(?:dr|prof|professor|mr|mrs|ms|miss|sir)\.?(?=\s|$)\s*/i;
// anything that's not a letter, combining mark, whitespace, hyphen or apostrophe
const NON_NAME_CHARS_RE = /[^\p{L}\p{M}\s'’-]/gu;

function fixCase(word: string): string {
  if (word === word.toLowerCase() || word === word.toUpperCase()) {
    return word
      .toLowerCase()
      .replace(/(^|[-'’])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());
  }
  return word;
}

export function cleanFirstName(raw: string | null | undefined): string {
  const original = (raw ?? "").normalize("NFKC").trim();
  if (!original) return "";
  let s = original;
  let changed = false;

  // Remove titles (possibly repeated: "Prof. Dr. Jane")
  for (;;) {
    const next = s.replace(PREFIX_RE, "");
    if (next === s || !next.trim()) break;
    s = next;
    changed = true;
  }

  const noSymbols = s.replace(NON_NAME_CHARS_RE, " ");
  if (noSymbols !== s) changed = true;
  s = noSymbols.replace(/\s+/g, " ").trim().replace(/^[-'’]+|[-'’]+$/g, "");

  if (!s) return "";
  const words = s.split(" ");
  if (changed && words.length > 1) s = words[0];
  return s.split(" ").map(fixCase).join(" ");
}

const COMPANY_SUFFIXES = new Set([
  "inc", "incorporated", "llc", "ltd", "limited", "llp", "lp", "corp", "corporation",
  "gmbh", "plc", "co", "pte", "pvt", "pty", "sa", "sas", "sarl", "srl", "spa", "bv", "nv",
  "ag", "ab", "oy", "kg", "ug", "ulc", "pllc", "pc", "lc", "sl", "kk",
]);

function suffixToken(tok: string): string {
  return tok.toLowerCase().replace(/[.,]/g, "");
}

/** Remove trailing legal-entity suffixes: "Acme Co., Ltd." -> "Acme". */
export function stripCompanySuffixes(name: string): string {
  let tokens = name.trim().split(/\s+/).filter(Boolean);
  // also split glued punctuation forms like "Acme,Inc."
  tokens = tokens.flatMap((t) => (/^[^,]+,[^,]+$/.test(t) ? t.split(",") : [t])).filter(Boolean);
  while (tokens.length > 1) {
    const last = suffixToken(tokens[tokens.length - 1]);
    if (COMPANY_SUFFIXES.has(last)) {
      tokens.pop();
      continue;
    }
    // multi-token dotted forms: "L.L.C." handled above; "S. A." -> check last two joined
    if (tokens.length > 2) {
      const two = suffixToken(tokens[tokens.length - 2] + tokens[tokens.length - 1]);
      if (COMPANY_SUFFIXES.has(two)) {
        tokens.splice(-2, 2);
        continue;
      }
    }
    break;
  }
  return tokens.join(" ").replace(/[\s,.;:&-]+$/g, "").trim();
}

function isAcronym(s: string): boolean {
  const t = s.trim();
  return !/\s/.test(t) && /^[A-Z0-9&]{2,6}$/.test(t);
}

export function cleanCompanyName(raw: string | null | undefined): string {
  let s = (raw ?? "").normalize("NFKC").trim();
  if (!s) return "";
  // drop emoji / trademark-ish symbols
  s = s.replace(/[\p{Extended_Pictographic}™®©℠]/gu, "").replace(/\s+/g, " ").trim();

  // Parenthetical: "TFWW, Inc (TForce Worldwide)" -> "TForce Worldwide",
  // "Golden Star Technology Inc (GST)" -> "Golden Star Technology"
  const paren = s.match(/^(.*?)\s*\(([^)]*)\)\s*(.*)$/);
  if (paren) {
    const before = stripCompanySuffixes(paren[1]);
    const inside = paren[2].trim();
    const after = paren[3].trim();
    if (before && isAcronym(before) && inside.split(/\s+/).length >= 2) {
      s = inside;
    } else if (before) {
      s = [paren[1].trim(), after].filter(Boolean).join(" ");
    } else {
      s = inside;
    }
  }

  // Taglines: "Forceget Supply Chain Logistics - Powered by AI", "Acme | Cloud", "Acme: the best"
  const tagSplit = s.split(/\s+[-–—|:]\s+|\s*\|\s*|:\s+/);
  if (tagSplit.length > 1 && tagSplit[0].trim()) s = tagSplit[0];
  // "Innovative, from Clarivate", "Acme, a Foo company"
  s = s.replace(/,\s+(?:from|a|an|the|by|part of|now)\b.*$/i, "");

  s = stripCompanySuffixes(s);
  return s.replace(/^[\s,.;:-]+|[\s,.;:-]+$/g, "").trim();
}

// ---------------------------------------------------------------------------
// Keys used for de-duplicating LLM work
// ---------------------------------------------------------------------------

export function titleKey(title: string | null | undefined): string {
  return (title ?? "").toLowerCase().replace(/\s+/g, " ").trim();
}

export function companyKey(companyDomain: string, companyName: string, emailDom: string): string {
  if (companyDomain) return `d:${companyDomain}`;
  const n = slug(cleanCompanyName(companyName));
  if (n) return `n:${n}`;
  if (emailDom) return `e:${emailDom}`;
  return "unknown";
}
