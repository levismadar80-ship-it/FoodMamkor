/**
 * A check that walks the site's pages takes them from e2e/axe-routes.ts, never
 * from a list of its own.
 *
 * Fails when: a page left out of a sweep (NOT_YET in e2e/sweep-pages.ts) is not
 * a page any more, or that list grew · a file under e2e/ or scripts/ holds a
 * new list of five or more of our pages written by hand · a file named in
 * BY_HAND no longer holds one.
 *
 * Why: 28/12/2026, «every page was checked» was untrue six times over. Each
 * sweep held its own list, so of 160 pages dark mode opened 6 and one of its
 * seven addresses was the «page not found» screen.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fixedPages, NOT_SCANNED, OWN_TEST, SCANNED } from "../e2e/axe-routes";
import { NOT_YET } from "../e2e/sweep-pages";

const ROOT = path.resolve(__dirname, "..", "..");
const MANY = 5;

/** How many pages each sweep leaves out today. Lower the number with the list; never raise it. */
const LEFT_AT_MOST = {
  "small-targets guest": 48,
  "small-targets admin": 13,
  "cut-labels guest": 61,
  "dark-contrast guest": 70,
  "type-and-overflow guest": 51,
  "assistant guest": 68,
};

/** Lists of our pages that are still written by hand, and why. A sweep of «every page» is never a reason. */
const BY_HAND = {
  "frontend/e2e/flows/30-admin-panel-tabs.spec.ts": "the six admin tabs the card names",
  "frontend/e2e/flows/44-text-scale.spec.ts": "a chosen sample: one page of each layout",
  "frontend/e2e/flows/49-saved-city-no-flip.spec.ts": "the lists that share the top bar's city button",
  "frontend/e2e/flows/50-returning-visitor-no-shift.spec.ts": "the pages that read what the browser saved",
  "frontend/e2e/flows/57-first-frame-controls.spec.ts": "the sitemap's pages, and the seven it leaves out",
  "frontend/e2e/flows/58-back-keeps-the-list.spec.ts": "the pages whose top bar is compared",
  "frontend/e2e/flows/66-discovery-city-parity.spec.ts": "the discovery pages, one top bar",
  "frontend/e2e/flows/68-repeated-copy.spec.ts": "to move to sweepPages(): 7 of the public pages, 14 owner screens, 3 admin screens",
  "frontend/e2e/flows/69-viewport-parity.spec.ts": "to move to sweepPages(): 13 of the public pages",
  "frontend/e2e/flows/72-no-empty-hold.spec.ts": "the sitemap's pages, and the seven it leaves out",
  "frontend/e2e/flows/74-home-nav-no-shift.spec.ts": "the discovery pages, one top bar",
  "frontend/e2e/flows/76-discovery-bar-parity.spec.ts": "the discovery pages, one top bar",
  "frontend/e2e/flows/82-random-taps.spec.ts": "a chosen sample: where the random walk starts",
  "frontend/e2e/flows/88-focus-not-covered.spec.ts": "a chosen sample: the long walk on every PR; every page is walked nightly",
  "frontend/e2e/flows/98-header-page-column.spec.ts": "the lists as wide as the header; narrow pages differ on purpose",
  "frontend/e2e/flows/99-controls-stay-while-scrolling.spec.ts": "the lists with controls that stay while scrolling",
  "frontend/e2e/flows/manual/auth.spec.ts": "the public pages of the noindex check",
  "frontend/e2e/flows/manual/dashboard-shell.spec.ts": "the links the tools card must hold",
  "frontend/e2e/flows/manual/legal.spec.ts": "the links the footer must hold",
  "frontend/e2e/golden/07-a1-admin.spec.ts": "server addresses that share a name with admin pages",
  "frontend/e2e/marketing/_site-pictures-list.mjs": "the pictures marketing uses",
  "frontend/e2e/mobile-audit/mobile-audit.spec.ts": "a one-off audit run by hand",
  "scripts/ios-sim/side_swipe_check.py": "a chosen sample for the slow iPhone simulator: public pages with sideways rows; spec 105 reads every page",
};

const PAGES = new Set([...OWN_TEST, ...Object.values(SCANNED).flat().map((e) => e.route), ...Object.keys(NOT_SCANNED)]);

/** The most of our own pages spelled in one array of the file. Pure, so a control can break it. */
export function pagesByHand(source, pages) {
  const arrays = [...source.matchAll(/\[([^[\]]{20,})\]/g)].map((m) => m[1]);
  return Math.max(0, ...arrays.map((a) => new Set([...a.matchAll(/["'](\/[a-z0-9\-/]*)["']/g)].map((q) => q[1]).filter((p) => pages.has(p))).size));
}

function filesWithLists() {
  const found = [];
  for (const dir of ["frontend/e2e", "scripts"]) {
    for (const f of fs.readdirSync(path.join(ROOT, dir), { recursive: true }).map(String)) {
      const rel = `${dir}/${f}`.replaceAll("\\", "/");
      if (!/\.(ts|js|mjs|py|sh)$/.test(rel) || rel.includes("node_modules")) continue;
      if (rel === "frontend/e2e/axe-routes.ts" || rel === "frontend/e2e/sweep-pages.ts") continue;
      if (pagesByHand(fs.readFileSync(path.join(ROOT, rel), "utf8"), PAGES) >= MANY) found.push(rel);
    }
  }
  return found.sort();
}

describe("control: a list by hand is seen", () => {
  const pages = new Set(["/a", "/b", "/c", "/d", "/e"]);
  it("five pages in one array", () => expect(pagesByHand('const P = ["/a", "/b", "/c", "/d", "/e"];', pages)).toBe(5));
  it("the same page five times is one page", () => expect(pagesByHand('const P = ["/a", "/a", "/a", "/a", "/a"];', pages)).toBe(1));
  it("addresses that are not our pages", () => expect(pagesByHand('const P = ["/x", "/y", "/z", "/w", "/v", "/u"];', pages)).toBe(0));
});

describe("the pages a sweep leaves out", () => {
  for (const [sweep, roles] of Object.entries(NOT_YET)) {
    for (const [role, left] of Object.entries(roles)) {
      it(`${sweep}, ${role}: real pages, each once, and no more than before`, () => {
        expect(left.filter((p) => !fixedPages(role).includes(p))).toEqual([]);
        expect(new Set(left).size).toBe(left.length);
        expect(left.length).toBeLessThanOrEqual(LEFT_AT_MOST[`${sweep} ${role}`]);
      });
    }
  }
});

describe("no new list of pages by hand", () => {
  it("each file that holds one is in BY_HAND with its reason; a new sweep uses sweepPages()", () => {
    expect(filesWithLists()).toEqual(Object.keys(BY_HAND).sort());
  });

  it("each reason says something", () => {
    expect(Object.entries(BY_HAND).filter(([, why]) => why.length < 15)).toEqual([]);
  });
});
