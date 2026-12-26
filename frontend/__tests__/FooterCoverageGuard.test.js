/**
 * Sapir 26/12/2026: «מה בעונה עכשיו» (/producers/season) was in the sitemap
 * and linked from one home section, so PublicPageReachabilityGuard (MEH-3265)
 * was green, yet the footer never got it. That guard asks "is there SOME
 * link?"; this one asks "did someone decide about the footer?".
 *
 * Big sites keep a footer link list for every top-level page and treat a new
 * indexed page with no footer decision as a review item (the footer is the
 * one link block on every page, so it is what crawlers and people fall back
 * on). Here the decision is code: every page Google is offered (the static
 * sitemap list and the hubs) is either linked from components/Footer.jsx, or
 * listed in NOT_IN_FOOTER with the reason and the page that links to it.
 *
 * Fails when:
 *   1. an offered page is neither in the footer nor in NOT_IN_FOOTER;
 *   2. a NOT_IN_FOOTER entry is stale: the page is in the footer now, or is no
 *      longer offered;
 *   3. a NOT_IN_FOOTER entry's parent page is not in the footer itself (a page
 *      left out of the footer is one tap from a page that is in it).
 *
 * Known limits:
 *   - a footer link behind a flag or supply gate (events, rescue…) counts
 *     even when the gate hides it today, as in the MEH-3265 guard;
 *   - only the static list and the hubs are read. Families that app/sitemap.js
 *     builds from data (business pages, categories, regions, holidays, diets,
 *     /join/for/*) are not; their index pages are what the footer carries;
 *   - it checks that a `via` page is in the footer, not that it still links
 *     the child; PublicPageReachabilityGuard holds that some link exists.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { SITEMAP_STATIC_PAGES } from "@/lib/sitemap-static";
import { HUBS } from "@/lib/listing-supply";
import { PRICING_PATH } from "@/lib/pricing";
import { ORDERS_GUIDE_PATH } from "@/lib/orders-guide";

const FOOTER = path.resolve(__dirname, "../components/Footer.jsx");

/** Constants the footer links through, and the path each holds. */
const FOOTER_CONSTANTS = { PRICING_PATH, ORDERS_GUIDE_PATH };

/**
 * Offered pages that stay out of the footer on purpose. `via`: the page in
 * the footer that links to it (one tap away).
 */
const NOT_IN_FOOTER = {
  "/join/compare": { via: "/join/tools", why: "a block of /join and /join/tools, one comparison for a business deciding" },
  "/join/check": { via: "/join/tools", why: "one of the free tools, in the free-tools block of /join/tools" },
  "/join/rescue": { via: "/join/tools", why: "the guide of one tool, linked from that tool's row" },
  "/join/group-buys": { via: "/join/tools", why: "the guide of one tool, linked from that tool's row" },
  "/register/producer": { via: "/join", why: "the sign-up form; the footer leads to /join, whose button opens it" },
  "/terms/business": { via: "/terms", why: "a part of the terms, linked from /terms" },
};
/** Every single guide is one tap from the guides index, which is in the footer. */
const GUIDES_INDEX = "/about/for-businesses/guides";

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Block comments, then line comments (never the «//» of a «https://»). */
const stripComments = (src) =>
  src
    .split("/*")
    .map((part, i) => (i === 0 ? part : part.slice(part.indexOf("*/") + 2)))
    .join("")
    .split("\n")
    .map((line) => {
      const at = line.search(/(?<!:)\/\//);
      return at === -1 ? line : line.slice(0, at);
    })
    .join("\n");

/** True when the footer source links to `route` by literal or by a known constant. */
export function footerLinks(source, route) {
  // Spaces around «=», «:» and «{» are removed first, so the patterns need no
  // optional repeats (they backtrack).
  const code = stripComments(source).replace(/ ?([=:{]) ?/g, "$1");
  if (route === "") return /\bhref=\{?["']\/["']/.test(code);
  const literal = new RegExp(String.raw`\bhref[=:]\{?["'\`]${escapeRe(route)}(?=["'\`#?])`);
  if (literal.test(code)) return true;
  return Object.entries(FOOTER_CONSTANTS).some(
    ([name, value]) => value === route && new RegExp(String.raw`\bhref[=:]\{?${name}\b`).test(code)
  );
}

/** Problems for `offered` pages against a footer source and the decisions. */
export function footerProblems({ offered, source, notInFooter }) {
  const problems = [];
  const isGuide = (p) => p.startsWith(`${GUIDES_INDEX}/`);
  for (const p of offered) {
    const linked = footerLinks(source, p);
    if (linked) continue;
    if (isGuide(p) && footerLinks(source, GUIDES_INDEX)) continue;
    if (!(p in notInFooter)) {
      problems.push(`${p || "/"}: offered to Google but not in the footer, and no NOT_IN_FOOTER decision`);
    }
  }
  for (const [p, { via }] of Object.entries(notInFooter)) {
    if (!offered.includes(p)) problems.push(`${p}: NOT_IN_FOOTER entry for a page no longer offered; delete it`);
    else if (footerLinks(source, p)) problems.push(`${p}: NOT_IN_FOOTER entry is stale, the footer links it now; delete it`);
    if (!footerLinks(source, via)) problems.push(`${p}: its NOT_IN_FOOTER parent ${via} is not in the footer either`);
  }
  return problems;
}

describe("footer coverage guard — controls", () => {
  const source = `const a = [{ href: "/map" }, { href: PRICING_PATH }, { href: "/join/tools" }]; <Link href="/">x</Link>`;
  it("green: footer literal, constant and home logo", () => {
    expect(footerProblems({ offered: ["", "/map", "/join/pricing", "/join/tools"], source, notInFooter: {} })).toEqual([]);
  });
  it("1: a new offered page with no decision is red", () => {
    expect(footerProblems({ offered: ["/map", "/producers/season"], source, notInFooter: {} })).toEqual([
      "/producers/season: offered to Google but not in the footer, and no NOT_IN_FOOTER decision",
    ]);
  });
  it("1: a decision makes it green", () => {
    const notInFooter = { "/producers/season": { via: "/map", why: "x" } };
    expect(footerProblems({ offered: ["/map", "/producers/season"], source, notInFooter })).toEqual([]);
  });
  it("1: a link in a comment does not count", () => {
    const commented = `// { href: "/producers/season" }\n${source}`;
    expect(footerProblems({ offered: ["/producers/season"], source: commented, notInFooter: {} })).toHaveLength(1);
  });
  it("1: a prefix is not a link", () => {
    expect(footerLinks(`{ href: "/join" }`, "/join/tools")).toBe(false);
  });
  it("2: a stale decision is red", () => {
    const notInFooter = { "/map": { via: "/join/tools", why: "x" }, "/gone": { via: "/map", why: "x" } };
    expect(footerProblems({ offered: ["/map"], source, notInFooter })).toEqual([
      "/map: NOT_IN_FOOTER entry is stale, the footer links it now; delete it",
      "/gone: NOT_IN_FOOTER entry for a page no longer offered; delete it",
    ]);
  });
  it("3: a parent that is not in the footer is red", () => {
    const notInFooter = { "/x": { via: "/nowhere", why: "x" } };
    expect(footerProblems({ offered: ["/x"], source, notInFooter })).toEqual([
      "/x: its NOT_IN_FOOTER parent /nowhere is not in the footer either",
    ]);
  });
});

describe("footer coverage guard — the repo", () => {
  const source = fs.readFileSync(FOOTER, "utf8");
  const offered = [...SITEMAP_STATIC_PAGES.map((p) => p.path), ...Object.values(HUBS).map((h) => h.path)];
  it("control: the real lists are read", () => {
    expect(offered).toContain("/producers/season");
    expect(offered).toContain("/events");
    expect(footerLinks(source, "/terms")).toBe(true);
  });
  it("every page offered to Google is in the footer or has a written reason", () => {
    expect(footerProblems({ offered, source, notInFooter: NOT_IN_FOOTER })).toEqual([]);
  });
});
