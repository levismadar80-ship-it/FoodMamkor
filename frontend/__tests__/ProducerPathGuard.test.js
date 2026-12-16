/**
 * `/producer/[id]` takes a UUID only (app/[locale]/producer/[id]/page.js calls
 * GET /producers/{id}; a slug there is a 422 → «בית העסק הזה לא נמצא»). The
 * surprise-bag row linked `/producer/${producer.slug || producer.id}` and every
 * bag opened the not-found page.
 *
 * producerPath() / rescueOfferPath() produce the right path per key.
 *
 * The source scans (no hand-built `/producer/${…slug…}`, MEH-3707's hand-copied
 * slug-or-id rule) moved to the ESLint rule structural/producer-path-owner
 * (MEH-3531), which reads the AST instead of single lines.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { producerPath, rescueOfferPath, RESCUE_SECTION_ID } from "@/lib/producer-path";

const ROOT = path.resolve(__dirname, "..");
const UUID = "48a62a03-58c4-463b-82f4-cdba3b4701c9";

describe("producerPath", () => {
  it("prefers the slug route", () => {
    expect(producerPath({ slug: "ruach-hasadeh", id: UUID })).toBe("/ruach-hasadeh");
  });
  it("falls back to /producer/{uuid} without a slug", () => {
    expect(producerPath({ slug: null, id: UUID })).toBe(`/producer/${UUID}`);
  });
  // MEH-4503: an organizer has no business page; /{slug} and /producer/{id}
  // both answer 404 for her (measured on staging 15/12). Her page is
  // /organizers/{slug}, and with no slug there is no page to link.
  it("an organizer goes to /organizers/{slug}, and has no path without a slug", () => {
    expect(producerPath({ kind: "organizer", slug: "shuk-ha-ikarim", id: UUID })).toBe(
      "/organizers/shuk-ha-ikarim",
    );
    expect(producerPath({ kind: "organizer", slug: null, id: UUID })).toBeNull();
    expect(producerPath({ kind: "producer", slug: "ruach-hasadeh", id: UUID })).toBe("/ruach-hasadeh");
  });
  it("returns null with neither key", () => {
    expect(producerPath({ name: "x" })).toBeNull();
    expect(producerPath(null)).toBeNull();
  });
  // MEH-3586: a bag opens its own page, keyed on the OFFER id (not the business).
  it("rescueOfferPath is the bag's own page, and null without an id", () => {
    expect(rescueOfferPath({ id: UUID })).toBe(`/rescue/${UUID}`);
    expect(rescueOfferPath({})).toBeNull();
    expect(rescueOfferPath(null)).toBeNull();
  });
  it("the anchor is the id RescueSection actually renders", () => {
    const src = fs.readFileSync(path.join(ROOT, "components/rescue/RescueSection.jsx"), "utf8");
    expect(src).toContain("id={RESCUE_SECTION_ID}");
    expect(RESCUE_SECTION_ID).toBe("section-rescue");
  });
});

// The source scans that lived here (a `/producer/${…slug…}` link, a hand-copied
// slug-or-id rule) are ESLint rules since MEH-3531: structural/producer-path-owner
// in eslint-rules/structural.mjs, tested in __tests__/StructuralLintRules.test.js.
// It reads the AST, so a template split across lines no longer escapes it.
