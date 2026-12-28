/**
 * MEH-4605: a client page under a [param] segment renders per request.
 *
 * A "use client" page that reads its id with useParams() can't be
 * prerendered: at build time the id is unknown, and next build stops with
 * «client rendering was requested outside a Suspense boundary». Those pages
 * used to pass only by accident, because the root layout's canonical made
 * every page's metadata wait for the request path. That canonical is gone, so
 * each such page needs a layout at or below its [param] segment that awaits
 * connection(), directly or by re-exporting lib/per-request-layout.js. Without one, the next page like this breaks the build on
 * Vercel, not in review.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const APP = path.resolve(__dirname, "..", "app");

// Skips leading whitespace and comments with indexOf, not a regex, so a file
// full of "/*" can't make the check backtrack (CodeQL js/redos).
export function isClientModule(src) {
  let i = 0;
  for (;;) {
    while (i < src.length && /\s/.test(src[i])) i += 1;
    if (src.startsWith("//", i)) {
      const end = src.indexOf("\n", i);
      if (end === -1) return false;
      i = end + 1;
    } else if (src.startsWith("/*", i)) {
      const end = src.indexOf("*/", i + 2);
      if (end === -1) return false;
      i = end + 2;
    } else {
      return src.startsWith('"use client"', i) || src.startsWith("'use client'", i);
    }
  }
}

export function awaitsConnection(src) {
  return /\bimport\s*\{[^}]*\bconnection\b[^}]*\}\s*from\s*["']next\/server["']/.test(src) && /\bawait\s+connection\s*\(\s*\)/.test(src);
}

// A layout that re-exports the shared per-request layout counts as awaiting connection().
export function reExportsPerRequestLayout(src) {
  return /export\s*\{\s*default\s*\}\s*from\s*["'](?:@\/lib|(?:\.\.\/)+lib)\/per-request-layout(?:\.js)?["']/.test(src);
}

function pages(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) pages(full, out);
    else if (/^page\.(js|jsx|ts|tsx)$/.test(e.name)) out.push(full);
  }
  return out;
}

// Segments between app/[locale] and the page, e.g. ["producer", "dashboard", "recipes", "[id]", "edit"].
function segmentsBelowLocale(pageFile) {
  const rel = path.relative(path.join(APP, "[locale]"), path.dirname(pageFile));
  return rel.startsWith("..") ? null : rel.split(path.sep).filter(Boolean);
}

function hasPerRequestLayout(pageFile) {
  const segs = segmentsBelowLocale(pageFile);
  const firstParam = segs.findIndex((s) => s.startsWith("["));
  for (let i = segs.length; i > firstParam; i -= 1) {
    const dir = path.join(APP, "[locale]", ...segs.slice(0, i));
    for (const name of ["layout.js", "layout.jsx", "layout.tsx", "layout.ts"]) {
      const f = path.join(dir, name);
      if (!fs.existsSync(f)) continue;
      const src = fs.readFileSync(f, "utf8");
      if (awaitsConnection(src) || reExportsPerRequestLayout(src)) return true;
    }
  }
  return false;
}

describe("MEH-4605: client [param] pages render per request", () => {
  it("the detectors read what they should", () => {
    expect(isClientModule('"use client";\nexport default 1;')).toBe(true);
    expect(isClientModule("// @ts-check\n'use client';")).toBe(true);
    expect(isClientModule("export default 1;")).toBe(false);
    expect(isClientModule('/* MEH */\n"use client";')).toBe(true);
    expect(isClientModule("/*" + "*//*".repeat(50000))).toBe(false);
    expect(awaitsConnection('import { connection } from "next/server";\nexport default async function L({children}){ await connection(); return children; }')).toBe(true);
    expect(awaitsConnection("// await connection() some day\nexport default 1;")).toBe(false);
    expect(reExportsPerRequestLayout('export { default } from "@/lib/per-request-layout";')).toBe(true);
    expect(reExportsPerRequestLayout('export { default } from "@/lib/other-layout";')).toBe(false);
  });

  it("the shared per-request layout awaits connection()", () => {
    expect(awaitsConnection(fs.readFileSync(path.resolve(APP, "..", "lib/per-request-layout.js"), "utf8"))).toBe(true);
  });

  it("every client page under a [param] segment has a layout that awaits connection()", () => {
    const offenders = [];
    let checked = 0;
    for (const p of pages(path.join(APP, "[locale]"))) {
      const segs = segmentsBelowLocale(p);
      if (!segs || !segs.some((s) => s.startsWith("["))) continue;
      if (!isClientModule(fs.readFileSync(p, "utf8"))) continue;
      checked += 1;
      if (!hasPerRequestLayout(p)) offenders.push(path.relative(APP, p));
    }
    expect(checked).toBeGreaterThan(0);
    expect(offenders).toEqual([]);
  });
});
