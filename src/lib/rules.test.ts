import { describe, expect, it } from "vitest";
import {
  cleanCompanyName,
  cleanFirstName,
  domainFromWebsite,
  isValidEmail,
  normalizeEmail,
  postFitEmailCheck,
} from "./rules";

describe("email validation", () => {
  it.each([
    ["john@acme.com", true],
    ["pat@acme.io", true],
    ["travis.debenedetto@enginuityglobal.com", true],
    ["first+tag@sub.domain.co.uk", true],
    ["not-an-email", false],
    ["a@b", false],
    ["c@b", false],
    ["john@@acme.com", false],
    ["john acme@acme.com", false],
    ["john@acme", false],
    [".john@acme.com", false],
    ["", false],
  ])("%s -> %s", (email, ok) => {
    expect(isValidEmail(normalizeEmail(email))).toBe(ok);
  });

  it("normalizes case and whitespace for duplicate detection", () => {
    expect(normalizeEmail("  DUPLICATE@ACME.COM  ")).toBe("duplicate@acme.com");
  });
});

describe("company domain", () => {
  it.each([
    ["http://www.terasky.com", "terasky.com"],
    ["https://go.adapttechnology.com/Inventor-Corporate-Solutions", "adapttechnology.com"],
    ["http://www.GhostDraft.com", "ghostdraft.com"],
    ["https://themarlinalliance.com/about-us", "themarlinalliance.com"],
    ["acme.co.uk", "acme.co.uk"],
    ["", ""],
  ])("%s -> %s", (w, d) => expect(domainFromWebsite(w)).toBe(d));
});

describe("post-fit email checks (spec table)", () => {
  it.each([
    ["jane@gmail.com", "acme.com", false, "personal_email"],
    ["jane@gmail.com", "gmail.com", true, null],
    ["lee@otherco.com", "acme.com", false, "domain_mismatch"],
    ["pat@acme.io", "acme.com", true, null],
    ["john@acme.com", "acme.com", true, null],
    ["joe@sys-int.com", "sysint.com", true, null],
    ["joe@acmehq.com", "acme.com", true, null],
    ["x@protonmail.com", "acme.com", false, "personal_email"],
  ])("%s / %s", (email, dom, ok, reason) => {
    const r = postFitEmailCheck(email, dom);
    expect(r.ok).toBe(ok);
    if (!r.ok) expect(r.reason).toBe(reason);
  });
});

describe("first name cleaning", () => {
  it.each([
    ["Dr. Jane", "Jane"],
    ["Prof. John", "John"],
    ["Dr. Mary Ann", "Mary"],
    ["Jane Smith", "Jane Smith"],
    ["Mary Beth", "Mary Beth"],
    ["Mr Tom", "Tom"],
    ["Professor Ada Lovelace", "Ada"],
    ["🚀 Sarah", "Sarah"],
    ["Sarah 🚀 Lee", "Sarah"],
    ["Missy", "Missy"],
    ["Sir", "Sir"],
    ["kumuda", "Kumuda"],
    ["O'Neil", "O'Neil"],
    ["", ""],
  ])("%s -> %s", (raw, cleaned) => expect(cleanFirstName(raw)).toBe(cleaned));
});

describe("company name cleaning", () => {
  it.each([
    ["Forceget Supply Chain Logistics - Powered by AI", "Forceget Supply Chain Logistics"],
    ["TFWW, Inc (TForce Worldwide)", "TForce Worldwide"],
    ["Acme Inc", "Acme"],
    ["Northwind LLC", "Northwind"],
    ["Example Ltd.", "Example"],
    ["Automated Logistics Systems, LLC.", "Automated Logistics Systems"],
    ["xiQ, Inc.", "xiQ"],
    ["Golden Star Technology Inc (GST)", "Golden Star Technology"],
    ["Hubbard Supply Co.", "Hubbard Supply"],
    ["Acme Pte Ltd", "Acme"],
    ["Acme Co., Ltd.", "Acme"],
    ["Acme L.L.C.", "Acme"],
    ["Sweet Futures 1, LLC", "Sweet Futures 1"],
    ["Innovative, from Clarivate", "Innovative"],
    ["3545 Consulting-Global", "3545 Consulting-Global"],
    ["TeraSky", "TeraSky"],
  ])("%s -> %s", (raw, cleaned) => expect(cleanCompanyName(raw)).toBe(cleaned));
});
