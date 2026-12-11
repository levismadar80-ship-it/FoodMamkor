// Self-test of sweep-coverage.mjs against the real docs/FEATURES.md table.
// Run: node --test scripts/qa/sweep-coverage.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { routesFromTable, uncovered, routeRegExp } from "./sweep-coverage.mjs";

const table = readFileSync(new URL("../../docs/FEATURES.md", import.meta.url), "utf8");
const routes = routesFromTable(table);

test("reads one route per page file (the table is guarded to match them)", () => {
  const appDir = new URL("../../frontend/app/[locale]", import.meta.url).pathname;
  let pages = 0;
  const walk = (d) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/^page\.(js|jsx|ts|tsx)$/.test(f)) pages++;
    }
  };
  walk(appDir);
  assert.equal(routes.length, pages);
  assert.ok(routes.includes("/producers/[category]/[region]"));
});

test("an empty list covers nothing", () => {
  assert.equal(uncovered(routes, "").missing.length, routes.length);
});

test("a visit covers its route, locale and query ignored; static beats dynamic", () => {
  const r = uncovered(routes, "/he/join/orders?x=1\n/he/producers/bread/haifa\n");
  assert.ok(!r.missing.includes("/join/orders"));
  assert.ok(!r.missing.includes("/producers/[category]/[region]"));
  assert.ok(r.missing.includes("/join"));
});

test("a skip needs a reason and a real route", () => {
  assert.equal(uncovered(routes, "skip /dev/components").errors.length, 1);
  assert.equal(uncovered(routes, "skip /nope -- x").errors.length, 1);
  assert.ok(!uncovered(routes, "skip /dev/components -- dev page").missing.includes("/dev/components"));
});

test("route patterns", () => {
  assert.ok(routeRegExp("/").test("/"));
  assert.ok(!routeRegExp("/order/[id]").test("/order"));
  assert.ok(routeRegExp("/order/[id]").test("/order/abc"));
});
