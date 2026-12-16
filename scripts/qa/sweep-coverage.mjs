#!/usr/bin/env node
// Module:   sweep-coverage
// Purpose:  Before a site-wide design or QA sweep is reported, check that it
//           covered every page. The list of pages is the route table in
//           docs/FEATURES.md (complete: features-route-guard.sh fails a PR
//           that adds a page without a row). A sweep list built by hand from
//           the menus missed 37 of 108 pages on 10/12 (design pass 2).
// Usage:    node scripts/qa/sweep-coverage.mjs <sweep-list.txt>
//           Each line of the list is a URL path that was opened and returned
//           200 (`/he/...` or without the locale), or
//           `skip <route> -- <reason>` for a page left out on purpose.
//           Blank lines and lines starting with # are ignored.
// Exit:     0 when every route has a URL or a skip with a reason;
//           1 and the list of uncovered routes otherwise; 2 on bad input.
// Does NOT: open any page. Whether a page loaded (200, not the 404 page) is
//           the sweep's job: a 404 is a failure, never a covered page.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** Every route in the FEATURES.md route table: rows that start with | `/...` |. */
export function routesFromTable(markdown) {
  const out = new Set();
  for (const line of markdown.split("\n")) {
    const m = line.match(/^\|\s*`(\/[^`]*)`\s*\|/);
    if (m) out.add(m[1]);
  }
  return [...out];
}

/** A route pattern (`/producers/[category]/[region]`) as a RegExp over a path. */
export function routeRegExp(route) {
  if (route === "/") return /^\/?$/;
  const body = route
    .split("/")
    .filter(Boolean)
    .map((seg) => {
      if (/^\[\[\.\.\.[^\]]+\]\]$/.test(seg)) return "(?:/.*)?";
      if (/^\[\.\.\.[^\]]+\]$/.test(seg)) return "/.+";
      if (/^\[[^\]]+\]$/.test(seg)) return "/[^/]+";
      return "/" + seg.replace(/[.*+?^${}()|\\]/g, "\\$&");
    })
    .join("");
  return new RegExp("^" + body + "/?$");
}

/** Strip a locale prefix, a query and a hash. */
export function normalisePath(p) {
  const bare = p.trim().replace(/[?#].*$/, "");
  const noLocale = bare.replace(/^\/(he|en)(?=\/|$)/, "");
  return noLocale === "" ? "/" : noLocale;
}

/**
 * Which table routes the sweep list does not cover. A static route beats a
 * dynamic one, as in Next: `/join/orders` covers `/join/orders`, not `/join/[x]`.
 */
export function uncovered(routes, listText) {
  const visited = [];
  const skipped = new Map();
  const errors = [];
  for (const raw of listText.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const skip = line.match(/^skip\s+(\S+)\s+--\s+(\S.*)$/);
    if (skip) skipped.set(skip[1], skip[2]);
    else if (line.startsWith("skip")) errors.push(`a skip needs a reason: "${line}"`);
    else if (line.startsWith("/")) visited.push(normalisePath(line));
    else errors.push(`not a path or a skip: "${line}"`);
  }
  const dynamicCount = (r) => (r.match(/\[/g) || []).length;
  const covered = new Set();
  for (const path of visited) {
    const matches = routes.filter((r) => routeRegExp(r).test(path));
    if (!matches.length) continue;
    matches.sort((a, b) => dynamicCount(a) - dynamicCount(b));
    covered.add(matches[0]);
  }
  for (const r of skipped.keys()) if (!routes.includes(r)) errors.push(`skip names no route in the table: ${r}`);
  return { missing: routes.filter((r) => !covered.has(r) && !skipped.has(r)), errors, covered: covered.size, skipped: skipped.size };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const listPath = process.argv[2];
  if (!listPath) {
    console.error("usage: node scripts/qa/sweep-coverage.mjs <sweep-list.txt>");
    process.exit(2);
  }
  const routes = routesFromTable(readFileSync(resolve(ROOT, "docs/FEATURES.md"), "utf8"));
  if (routes.length === 0) {
    console.error("no routes read from docs/FEATURES.md: the table moved or changed shape; every result would be void");
    process.exit(2);
  }
  const r = uncovered(routes, readFileSync(listPath, "utf8"));
  for (const e of r.errors) console.error("error: " + e);
  console.log(`routes in docs/FEATURES.md: ${routes.length} · covered by a visit: ${r.covered} · skipped with a reason: ${r.skipped} · not covered: ${r.missing.length}`);
  for (const m of r.missing) console.log("  not covered: " + m);
  process.exit(r.errors.length ? 2 : r.missing.length ? 1 : 0);
}
