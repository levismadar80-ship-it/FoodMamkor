/**
 * MEH-4467 — every page is in the accessibility scan, or says why not.
 *
 * Fails when a page under app/[locale]/ is in neither list of
 * e2e/axe-routes.ts, is in two places, or when a list names a page that is
 * gone. A unit test and not a shell guard: it runs with the frontend suite on
 * every PR that adds a page, with no git fetch of its own.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { EXAMPLE_PAGES, NOT_SCANNED, OWN_TEST, PREVIEW_PAGE, REDIRECTS, SCANNED } from "../e2e/axe-routes";

const APP = path.resolve(__dirname, "..", "app", "[locale]");

/** Every page file under `dir`, as its route; route groups `(x)` add nothing. */
export function pagesOnDisk(dir) {
  return fs
    .readdirSync(dir, { recursive: true })
    .map(String)
    .filter((f) => /(^|[\\/])page\.[jt]sx?$/.test(f))
    .map((f) => {
      const segs = path.dirname(f).split(path.sep).filter((s) => s !== "." && !/^\(.*\)$/.test(s));
      return `/${segs.join("/")}`;
    })
    .sort();
}

/** What is wrong between the pages and the two lists. Pure, so a control can break it. */
export function coverage(pages, { ownTest, scanned, notScanned }) {
  const listed = [...new Set([...ownTest, ...Object.values(scanned).flat().map((e) => e.route)])];
  const left = Object.keys(notScanned);
  return {
    missing: pages.filter((p) => !listed.includes(p) && !left.includes(p)),
    // A second state of a page is listed with its query (MEH-4590); the page itself must exist.
    gone: [...listed, ...left].filter((r) => !pages.includes(r.split("?")[0])),
    both: listed.filter((r) => left.includes(r)),
    noReason: left.filter((r) => notScanned[r].trim().length < 15),
    noAddress: Object.values(scanned).flat().filter((e) => (e.path ?? e.route).includes("[") && !(e.api && e.href)).map((e) => e.route),
  };
}

const CLEAN = { missing: [], gone: [], both: [], noReason: [], noAddress: [] };

describe("control: each fault is seen", () => {
  const lists = { ownTest: ["/"], scanned: { guest: [{ route: "/a" }] }, notScanned: { "/t/[token]": "needs a one-time token" } };
  const pages = ["/", "/a", "/t/[token]"];

  it("agreeing lists are clean", () => expect(coverage(pages, lists)).toEqual(CLEAN));
  it("a new page in neither list", () => expect(coverage([...pages, "/new"], lists).missing).toEqual(["/new"]));
  it("a listed page that was removed", () => expect(coverage(["/", "/t/[token]"], lists).gone).toEqual(["/a"]));
  it("a second state of a page, listed with its query: fine while the page exists, seen once it is gone", () => {
    const withState = { ...lists, scanned: { guest: [{ route: "/a" }, { route: "/a?way=form" }] } };
    expect(coverage(pages, withState)).toEqual(CLEAN);
    expect(coverage(["/", "/t/[token]"], withState).gone).toEqual(["/a", "/a?way=form"]);
  });
  it("a page both scanned and left out", () =>
    expect(coverage(pages, { ...lists, notScanned: { ...lists.notScanned, "/a": "some long enough reason" } }).both).toEqual(["/a"]));
  it("a page left out with no reason", () => expect(coverage(pages, { ...lists, notScanned: { "/t/[token]": "later" } }).noReason).toEqual(["/t/[token]"]));
  it("a parameter with no address to open", () =>
    expect(coverage([...pages, "/e/[id]"], { ...lists, scanned: { guest: [{ route: "/a" }, { route: "/e/[id]" }] } }).noAddress).toEqual(["/e/[id]"]));
});

describe("the real pages", () => {
  const pages = pagesOnDisk(APP);

  it("finds the pages (an empty walk would pass everything)", () => {
    expect(pages.length).toBeGreaterThan(100);
    expect(pages).toContain("/events"); // sits in a route group on disk
  });

  const withExample = Object.values(EXAMPLE_PAGES).flat().map((e) => e.route);

  it("is in one list only", () => {
    const all = [...Object.values(SCANNED).flat().map((e) => e.route), ...withExample, ...Object.keys(REDIRECTS), PREVIEW_PAGE.route];
    const twice = all.filter((r, i) => all.indexOf(r) !== i);
    expect(twice).toEqual(["/settings"]); // the owner's and the customer's
  });

  it("is in the accessibility scan, or says why not: e2e/axe-routes.ts", () => {
    expect(coverage(pages, { ownTest: [...OWN_TEST, PREVIEW_PAGE.route, ...withExample, ...Object.keys(REDIRECTS)], scanned: SCANNED, notScanned: NOT_SCANNED })).toEqual(CLEAN);
  });
});
