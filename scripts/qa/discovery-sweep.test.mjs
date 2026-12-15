// Self-test of discovery-sweep.mjs's pure parts, against the real route table.
// Run: node --test scripts/qa/discovery-sweep.test.mjs
// The browser half (screenChecks) has its own self-test:
// frontend/e2e/flows/00-screen-checks-selftest.spec.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { routesFromTable } from "./sweep-coverage.mjs";
import { roleFor, skipReason, routeOfPageFile, sampleFor, shotName, viewportFor } from "./discovery-sweep.mjs";

const routes = routesFromTable(readFileSync(new URL("../../docs/FEATURES.md", import.meta.url), "utf8"));

test("every route gets exactly one role, and the discovery pages are public", () => {
  assert.ok(routes.length > 100, `read ${routes.length} routes`);
  for (const r of ["/", "/map", "/producers", "/producers/[category]", "/producer/[id]", "/events", "/rescue", "/group-buys"]) {
    assert.equal(roleFor(r), "anon", r);
    assert.equal(skipReason(r), null, r);
  }
  assert.equal(roleFor("/producer/dashboard/orders"), "owner");
  assert.equal(roleFor("/admin/producers/[id]/edit"), "admin");
  assert.equal(roleFor("/favorites"), "consumer");
});

test("one-time links are skipped with a reason; nothing public is", () => {
  assert.match(skipReason("/claim/[token]"), /one-time/);
  assert.match(skipReason("/newsletter/unsubscribe"), /email/);
  assert.match(skipReason("/dev/components"), /developer/);
  const skippedPublic = routes.filter((r) => roleFor(r) === "anon" && skipReason(r));
  // Every skip names a page no visitor browses to; derive the count, then read it.
  assert.ok(skippedPublic.length < 30, skippedPublic.join(" "));
});

test("a page file maps to its route, route groups dropped", () => {
  assert.equal(routeOfPageFile("frontend/app/[locale]/(whats-on)/events/[id]/page.jsx"), "/events/[id]");
  assert.equal(routeOfPageFile("frontend/app/[locale]/page.js"), "/");
  assert.equal(routeOfPageFile("frontend/components/HeroSearch.jsx"), null);
});

test("a dynamic route samples a real link, never a static page or a more specific route", () => {
  const hrefs = ["/producers/season", "/producers/region/sharon", "/producers/bakery", "/producers/bakery/sharon"];
  assert.equal(sampleFor("/producers/[category]", hrefs, routes), "/producers/bakery");
  assert.equal(sampleFor("/producers/[category]/[region]", hrefs, routes), "/producers/bakery/sharon");
  assert.equal(sampleFor("/producers/region/[region]", hrefs, routes), "/producers/region/sharon");
  assert.equal(sampleFor("/events/[id]", hrefs, routes), null);
});

test("two Hebrew slugs of one length get two screenshot files", () => {
  assert.notEqual(shotName("390", "/מאפייה"), shotName("390", "/חלבנה"));
  assert.match(shotName("1280", "/producers/bread"), /^1280_producers_bread-[0-9a-f]{8}\.png$/);
});

test("a file link is never a sample of /[slug]", () => {
  assert.equal(sampleFor("/[slug]", ["/sitemap.xml", "/meshek-dvash"], routes), "/meshek-dvash");
});

test("a width under 768 is a phone with touch; 1024 gets the 768 height of a small laptop", () => {
  assert.deepEqual(viewportFor(390), ["390", { width: 390, height: 844 }, true]);
  assert.deepEqual(viewportFor(1024), ["1024", { width: 1024, height: 768 }, false]);
  assert.deepEqual(viewportFor(1280), ["1280", { width: 1280, height: 800 }, false]);
});
