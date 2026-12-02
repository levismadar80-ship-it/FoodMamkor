// @ts-check
/**
 * MEH-3987 — a business that does not exist is rewritten by the middleware to
 * a path with status 404, and the page shown is whatever that path renders.
 * The path was `/__mm_not_found__`. That matches `app/[locale]` with the
 * locale `__mm_not_found__`: the layout calls `notFound()` for a bogus locale,
 * and with `cacheComponents` the answer was Next's built-in English 404
 * (`<html id="__next_error__">`), not the site's «לא מצאנו את הדף הזה»
 * (measured on a local build, 30/11). The target must be a path NO route
 * matches, so the router renders app/global-not-found.js.
 *
 * This reads the route tree as files. Nothing short of a build runs the
 * router; the built answer is held by e2e/flows/41-not-found-chrome.spec.ts.
 *
 * DISCRIMINATION: the old target is run through the same matcher and must
 * match a route. A matcher that matched nothing would fail that case.
 */
import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

vi.mock("next-intl/middleware", () => ({ default: () => () => ({ headers: new Map() }) }));
vi.mock("next/server", () => ({ NextResponse: { rewrite: vi.fn(), next: vi.fn() } }));
vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn() }));

import { NOT_FOUND_REWRITE_TAIL } from "@/middleware";

const APP = path.join(__dirname, "..", "app");

/** Every page route under app/, as a list of segment matchers. */
function pageRoutes() {
  /** @type {string[][]} */
  const routes = [];
  /** @param {string} dir @param {string[]} segs */
  const walk = (dir, segs) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        const name = entry.name;
        if (name.startsWith("_") || name.startsWith("@")) continue;
        // A route group adds no URL segment.
        walk(path.join(dir, name), /^\(.*\)$/.test(name) ? segs : [...segs, name]);
      } else if (/^page\.(js|jsx|ts|tsx)$/.test(entry.name)) {
        routes.push(segs);
      }
    }
  };
  walk(APP, []);
  return routes;
}

/** @param {string[]} route @param {string[]} url */
function matches(route, url) {
  for (let i = 0; i < route.length; i++) {
    const seg = route[i];
    if (/^\[\[?\.\.\./.test(seg)) return /^\[\[/.test(seg) || url.length > i;
    if (i >= url.length) return false;
    if (!/^\[.*\]$/.test(seg) && seg !== url[i]) return false;
  }
  return route.length === url.length;
}

const matching = (/** @type {string} */ pathname) => {
  const url = pathname.split("/").filter(Boolean);
  return pageRoutes().filter((r) => matches(r, url)).map((r) => `/${r.join("/")}`);
};

describe("the 404 rewrite target of the middleware (MEH-3987)", () => {
  it("control: the route tree was read, and the matcher finds real pages", () => {
    expect(pageRoutes().length).toBeGreaterThan(50);
    expect(matching("/he/producers")).toContain("/[locale]/producers");
    expect(matching("/he/some-business")).not.toEqual([]);
  });

  it("the old target matches a route (the locale layout), which is why it was wrong", () => {
    expect(matching("/__mm_not_found__")).not.toEqual([]);
  });

  it.each(["he", "en"])("/%s + the target matches no page route", (locale) => {
    expect(matching(`/${locale}${NOT_FOUND_REWRITE_TAIL}`)).toEqual([]);
  });
});
