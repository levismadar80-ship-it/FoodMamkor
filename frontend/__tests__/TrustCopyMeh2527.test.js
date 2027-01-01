/**
 * MEH-2527 — trust copy says only what the code does (site sweep 28/10).
 *
 * Each case names the promise that was false and pins its absence, so a
 * later copy edit that re-introduces it goes red. Wording itself is
 * Sapir-approved (28/10); these assert the claims, not the prose.
 */
import { heBadgeCopy } from "./helpers/he-badge-copy";
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import he from "@/messages/he.json";
import en from "@/messages/en.json";
import { BADGE_CONFIG } from "@/lib/badges";

// MEH-2827: the /about trust bodies are split into keys for the card layout
// (same words, joined back here) — the claims below are about the copy, not
// about how many paragraphs it renders in.
const PART_KEYS = /^(body_\d+|list_lead|item_\d+)$/;
const joined = (msgs, section) =>
  Object.entries(msgs.about.consumer[section])
    .filter(([k]) => PART_KEYS.test(k))
    .map(([, v]) => v)
    .join(" ");

describe("MEH-2527 trust copy", () => {
  it("about: does not promise a licence check for every business", () => {
    const body = joined(he, "verification");
    expect(body).not.toContain("בודקות רישיון עסק בתוקף");
    // MEH-2636: the pinned substring was "ואם יש לעסק רישיון". The claim this
    // case exists to protect is the CONDITIONAL — not a licence check on every
    // business — and that is unchanged; only the noun moved, to
    // "מסמך רישוי או אישור פטור", which is what verification_doc_type actually
    // records (license | exemption | cosmetics). So the conditional opener is
    // pinned on its own, and the time scope is pinned beside it.
    // MEH-4159 shortened body_2 («ואם יש לעסק…במועד ההצטרפות» →
    // «אם יש לעסק…כשהעסק מצטרף»); the conditional and the time scope stay.
    // MEH-4779 (Sapir, 22/12): the same limit said the other way round. The
    // badge is only for businesses whose papers were checked, a business
    // without it is told apart in words, and the date is the check's date.
    expect(body).toContain("רק אצל מי שבדקנו לו מסמך רישוי או אישור פטור");
    expect(body).toContain("לא בדקנו מסמכים שלו");
    expect(body).toContain("מראה מתי בדקנו");
    expect(joined(en, "verification")).not.toContain("we check a valid business license and");
    expect(joined(en, "verification")).toContain("only on a business whose licensing document or exemption we checked");
  });

  // MEH-2636: a NEW false promise this file now pins the absence of, in the
  // same shape as its siblings. The proposed wording for this ticket would have
  // told the reader to "see the expiry date on the business page" — but
  // `license_expires_at` is admin-only and explicitly OFF the public contract
  // (models.py:353 "ProducerAdminOut only, never the public
  // ProducerDetailOut/ListOut"), so the page shows the CHECK date and no expiry
  // date at all. The badge-withdrawal sentence in /terms is allowed to exist,
  // but only in its conditional form, because verification_status.py withdraws
  // the badge ONLY when an expiry was captured (NULL means "not captured",
  // never "expired").
  it("terms: never points the reader at an expiry date the page does not show", () => {
    const badge = he.terms.sections.verified.verified_badge_body;
    expect(badge).not.toContain("ראו תאריך תוקף בעמוד העסק");
    expect(badge).not.toContain("תאריך תוקף");
    // The withdrawal is mentioned today, and its condition must be mentioned
    // with it. The mention is pinned (not an `if`), so rewording it away makes
    // this go red instead of silently skipping the two checks below.
    expect(badge).toContain("התג יורד");
    expect(badge).toContain("אם נמסר לנו גם מועד הפקיעה");
    expect(badge).toContain("לא נמסר מועד פקיעה");
  });

  // MEH-2636: §2 denied doing exactly what §5 and /about describe. Pin the
  // absence of the blanket denial, and pin that the three surfaces agree.
  it("business terms §1 does not deny the document check that terms §4 and /about describe", () => {
    const outro = he.terms_business.sections.licensing.outro;
    expect(outro).not.toContain("אינה בודקת, מאמתת או מאשרת");
    expect(outro).toContain("במועד ההצגה בלבד");
    expect(outro).toContain("אינה מאמתת את המסמך מול הרשויות");
    expect(en.terms_business.sections.licensing.outro).not.toContain("does not inspect, verify, or approve");
  });

  // MEH-3026: a business can join without a licence, so §2 must not say every
  // business declared it holds all of them — that is the v2 registration text
  // the declaration dropped. It names the responsibility instead, and keeps
  // "not a party", which the legal papers (docs/legal/README.md) rest on.
  it("business terms §1 matches the v3 declaration: responsibility, not a claim of holding every licence", () => {
    const outro = he.terms_business.sections.licensing.outro;
    expect(outro).not.toContain("מחזיק בכל הרישיונות");
    expect(outro).toContain("אחראי לבדוק אילו רישיונות");
    expect(outro).toContain("לא יוצג לו תג \u00abמאומת\u00bb");
    expect(outro).toContain("ואינה צד לעסקה");
    expect(en.terms_business.sections.licensing.outro).not.toContain("holds all required licenses");
    expect(en.terms_business.sections.licensing.outro).toContain("is not a party to the transaction");
  });

  // MEH-2636: the section-level no-supervision clause covers §5's intro and
  // declared_body too, not just the badge. Deleting it as a "duplicate" would
  // narrow the disclaimer.
  it("business terms §2 keeps the no-ongoing-supervision clause (was terms §5)", () => {
    expect(he.terms_business.sections.indemnity.no_supervision).toContain("חובת פיקוח מתמשכת");
    expect(en.terms_business.sections.indemnity.no_supervision).toBeTruthy();
  });

  it("business FAQ: saving to favourites alone sends no update", () => {
    const a = he.about_business.faq.repeat_customers.a;
    expect(a).not.toContain("מקבלת עדכון אוטומטי");
    expect(a).toContain("יכולים להפעיל התראות");
  });

  it("showcase: no claim of a registry cross-check", () => {
    expect(he.about_business.showcase.items.verified.desc).not.toContain("רישיון בתוקף שנבדק");
  });

  // MEH-4459 (Sapir 08/12): a license is not required to join, so the FAQ
  // asks no «why do you require a license» question. Sapir 13/12: the licence
  // question is back, and its answer says the page goes up without one, and
  // that the licence only adds the «מאומת» badge.
  it("business FAQ: the licence question says a licence is not required", () => {
    const { q, a } = he.about_business.faq.license;
    expect(`${q} ${a}`).not.toMatch(/חובה|נדרש|דורש/);
    expect(a).toContain("\"מאומת\"");
    expect(en.about_business.faq.license.a).toContain("\"Verified\"");
  });

  it("dashboard FAQ: cities come only from signed-in visitors", () => {
    expect(he.about_business.faq.analytics.a).toContain("המבקרים שמחוברים לחשבון");
  });

  it("grass-fed tooltip states it is the business's own declaration", () => {
    expect(heBadgeCopy(BADGE_CONFIG.grass_fed).tooltip).toContain("לפי הצהרת בית העסק");
  });

  it("about explains the automatic «מובילת קהילה» badge in both locales", () => {
    expect(he.about.consumer.community_leader.heading).toBe(he.trust.tier_4.label);
    expect(joined(he, "community_leader")).toContain("10 ביקורות");
    expect(joined(he, "community_leader")).toContain("4.5");
    expect(joined(en, "community_leader")).toContain("10 reviews");
    expect(en.about.consumer.community_leader.heading).toBe(en.trust.tier_4.label);
  });

  it("the stated 10 / 4.5 thresholds are the ones the backend computes", () => {
    // If services/trust_tier.py moves either number, the About copy is stale.
    const src = readFileSync(
      resolve(__dirname, "../../backend/app/services/trust_tier.py"),
      "utf8",
    );
    expect(src).toMatch(/reviews_count", 0\) or 0\) >= 10 and/);
    expect(src).toMatch(/\) >= 4\.5:/);
  });
});
