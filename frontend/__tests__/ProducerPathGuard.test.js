/**
 * `/producer/[id]` takes a UUID only (app/[locale]/producer/[id]/page.js calls
 * GET /producers/{id}; a slug there is a 422 → «בית העסק הזה לא נמצא»). The
 * surprise-bag row linked `/producer/${producer.slug || producer.id}` and every
 * bag opened the not-found page.
 *
 * Two halves:
 *  1. producerPath() / rescueOfferPath() produce the right path per key.
 *  2. A source scan: no file under app/ components/ lib/ hand-writes a
 *     `/producer/${…}` template whose expression mentions `slug`. Build it with
 *     producerPath() instead.
 *
 * Shape-limited, on purpose: it catches the one-line template that shipped.
 * It also sees `"/producer/" + p.slug`. It does NOT see a template split
 * across lines, or a slug held in another variable first. The helper is the real fix; this only
 * stops the exact regression.
 *
 * MEH-3707 adds a third half: the CORRECT rule (`slug ? `/${slug}` :
 * `/producer/${id}``) was hand-copied into 12 files instead of calling
 * producerPath(). A one-line copy of that ternary now fails too, so the rule
 * has one owner. Same shape limit: a ternary split across lines is not seen.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { producerPath, rescueOfferPath, RESCUE_SECTION_ID } from "@/lib/producer-path";

const ROOT = path.resolve(__dirname, "..");
const SCAN_DIRS = ["app", "components", "lib"];
const UUID = "48a62a03-58c4-463b-82f4-cdba3b4701c9";

// `/producer/${ <expr containing "slug"> }` — the dead-link shape.
// `"/producer/" + <expr containing "slug">` — the same link by concatenation.
const SLUG_CONCAT = /["'`]\/producer\/["'`]\s*\+\s*[\w.?]*\bslug\b/;
const isBadLink = (line) => SLUG_UNDER_PRODUCER.test(line) || SLUG_CONCAT.test(line);
export const SLUG_UNDER_PRODUCER = /\/producer\/\$\{[^}]*\bslug\b[^}]*\}/;
// MEH-3707: a hand-copied slug-or-id rule — `/${…slug…}` and `/producer/${…}`
// on one line. Only lib/producer-path.js may hold it.
const SLUG_PATH = /`\/\$\{[^}]*\bslug\b[^}]*\}`/;
const ID_PATH = /`\/producer\/\$\{/;
export const isHandCopiedRule = (line) => SLUG_PATH.test(line) && ID_PATH.test(line);
const RULE_OWNER = path.join("lib", "producer-path.js");

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(js|jsx|mjs|ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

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

describe("no hand-written /producer/${…slug…} link", () => {
  it("the pattern catches the shape that shipped (self-test)", () => {
    expect(SLUG_UNDER_PRODUCER.test("href={`/producer/${producer.slug || producer.id}`}")).toBe(true);
    expect(SLUG_UNDER_PRODUCER.test("`/producer/${p.slug}`")).toBe(true);
    expect(isBadLink('href={"/producer/" + producer.slug}')).toBe(true);
    // The correct fallback shapes must stay legal.
    expect(isBadLink("p.slug ? `/${p.slug}` : `/producer/${p.id}`")).toBe(false);
    expect(isBadLink('"/producer/" + p.id')).toBe(false);
  });

  it("scans a real corpus (control: the files exist and include ProducerCard)", () => {
    const files = SCAN_DIRS.flatMap((d) => walk(path.join(ROOT, d)));
    expect(files.some((f) => f.endsWith(path.join("components", "ProducerCard.jsx")))).toBe(true);
    expect(files.length).toBeGreaterThan(100);
  });

  it("no source file builds /producer/ from a slug", () => {
    const offenders = SCAN_DIRS.flatMap((d) => walk(path.join(ROOT, d)))
      .flatMap((file) =>
        fs
          .readFileSync(file, "utf8")
          .split("\n")
          .map((line, i) => ({ line, n: i + 1 }))
          // Prose that quotes the bad shape (this file's own subject) is not a link.
          .filter(({ line }) => !/^\s*(\*|\/\/|\/\*|\{\/\*)/.test(line))
          .filter(({ line }) => isBadLink(line))
          .map(({ n }) => `${path.relative(ROOT, file)}:${n}`)
      );
    expect(offenders).toEqual([]);
  });
});

describe("the slug-or-id rule has one owner (MEH-3707)", () => {
  it("the pattern catches the copies that shipped (self-test)", () => {
    // Copied verbatim from the 12 sites MEH-3707 replaced.
    expect(isHandCopiedRule("  const baseHref = producer.slug ? `/${producer.slug}` : `/producer/${producer.id}`;")).toBe(true);
    expect(isHandCopiedRule("  const baseHref = `${p.slug ? `/${p.slug}` : `/producer/${p.id}`}?from=${MAP_REFERRER}`;")).toBe(true);
    expect(isHandCopiedRule("      router.push(slug ? `/${slug}` : `/producer/${id}`);")).toBe(true);
    // Not the rule: an id-only link, a slug-only link, the helper call.
    expect(isHandCopiedRule("href={`/producer/${event.producer_id}`}")).toBe(false);
    expect(isHandCopiedRule("href={`/${producer.slug}`}")).toBe(false);
    expect(isHandCopiedRule("const href = producerPath(p);")).toBe(false);
  });

  it("no file outside lib/producer-path.js hand-copies it", () => {
    const files = SCAN_DIRS.flatMap((d) => walk(path.join(ROOT, d)));
    // Control: the owner itself is in the corpus and is excluded by name only.
    expect(files.some((f) => f.endsWith(RULE_OWNER))).toBe(true);
    const offenders = files
      .filter((file) => !file.endsWith(RULE_OWNER))
      .flatMap((file) =>
        fs
          .readFileSync(file, "utf8")
          .split("\n")
          .map((line, i) => ({ line, n: i + 1 }))
          .filter(({ line }) => !/^\s*(\*|\/\/|\/\*|\{\/\*)/.test(line))
          .filter(({ line }) => isHandCopiedRule(line))
          .map(({ n }) => `${path.relative(ROOT, file)}:${n}`)
      );
    expect(offenders).toEqual([]);
  });
});
