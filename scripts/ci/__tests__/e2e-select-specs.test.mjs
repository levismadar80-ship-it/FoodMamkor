/**
 * node --test suite for scripts/ci/e2e-select-specs.mjs (MEH-4467).
 *
 * Most cases build a small Next-shaped tree in a temp folder, so each expected
 * spec list is known before the run. One case runs on the real repo, anchored
 * to files that exist on staging, so the selector is also checked against the
 * tree it will really read.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  select,
  matchScore,
  routeSegments,
  resolvePathToDirs,
  literalPaths,
  changedKeys,
  keyLiterals,
  readRouteMap,
  shardsFor,
} from "../e2e-select-specs.mjs";

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "..", "..");

function tree(files) {
  const root = mkdtempSync(path.join(tmpdir(), "e2e-select-"));
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), text);
  }
  return root;
}

const SPECS = {
  "frontend/e2e/flows/_helper.ts": "export const h = 1;\n",
  "frontend/e2e/flows/10-map.spec.ts": 'import { h } from "./_helper";\ntest("x", async ({ page }) => { await page.goto("/map"); });\n',
  "frontend/e2e/flows/11-about.spec.ts": 'test("x", async ({ page }) => { await page.goto("/he/about"); });\n',
  "frontend/e2e/flows/12-biz.spec.ts": "test(\"x\", async ({ page }) => { await page.goto(`/${slug}`); });\n",
  "frontend/e2e/flows/13-home.spec.ts": 'test("x", async ({ page }) => { await page.goto("/"); });\n',
  "frontend/e2e/flows/14-a.spec.ts": 'test("x", async ({ page }) => { await page.goto("/contact"); });\n',
  "frontend/e2e/flows/15-b.spec.ts": 'test("x", async ({ page }) => { await page.goto("/contact"); });\n',
  "frontend/e2e/flows/16-c.spec.ts": 'test("x", async ({ page }) => { await page.goto("/contact"); });\n',
};

const APP = {
  "frontend/app/[locale]/layout.js": 'import Footer from "@/components/Footer";\n',
  "frontend/app/[locale]/page.js": 'import Card from "@/components/Card";\n',
  "frontend/app/[locale]/map/page.js": 'import Pin from "@/components/Pin";\nimport Card from "@/components/Card";\n',
  "frontend/app/[locale]/about/page.js": 'export default function A() { const t = useTranslations("about"); return t("title"); }\n',
  "frontend/app/[locale]/[slug]/page.js": 'import Card from "../../../components/Card";\n',
  "frontend/app/[locale]/contact/page.js": "export default 1;\n",
  "frontend/components/Footer.jsx": "export default 1;\n",
  "frontend/components/Card.jsx": 'import { fmt } from "@/lib/fmt";\n',
  "frontend/components/Pin.jsx": "export default 1;\n",
  "frontend/components/Orphan.jsx": "export default 1;\n",
  "frontend/lib/fmt.js": "export const fmt = 1;\n",
  "frontend/messages/he.json": JSON.stringify({ about: { title: "new" }, ghost: { x: "1" } }),
};

const run = (root, changed, { map = "", base = {} } = {}) =>
  select({ repo: root, changed, routeMap: map, baseText: (f) => base[f] ?? null });

test("route precedence: a static folder beats [slug], [locale] is optional", () => {
  const dirs = ["frontend/app/[locale]/map", "frontend/app/[locale]/[slug]", "frontend/app/[locale]"];
  assert.equal(resolvePathToDirs("/map", dirs)[0], "frontend/app/[locale]/map");
  assert.equal(resolvePathToDirs("/he/map", dirs)[0], "frontend/app/[locale]/map");
  assert.equal(resolvePathToDirs("/some-farm", dirs)[0], "frontend/app/[locale]/[slug]");
  assert.equal(resolvePathToDirs("/", dirs)[0], "frontend/app/[locale]");
  assert.deepEqual(resolvePathToDirs("/a/b/c", dirs), []);
  assert.deepEqual(routeSegments("frontend/app/[locale]/(whats-on)/events"), ["[locale]", "events"]);
  assert.equal(matchScore(["[locale]", "x", "[...rest]"], ["x"]), -1);
  assert.ok(matchScore(["[locale]", "x", "[...rest]"], ["x", "a", "b"]) >= 0);
});

test("literal paths: goto strings and templates, not /api or files", () => {
  const got = literalPaths('goto("/he/map?x=1"); goto(`/producer/${id}`); fetch("/api/producers"); src="/logo.svg"; goto("/");');
  assert.deepEqual([...got].sort(), ["/", "/he/map", "/producer/x"]);
});

test("changed keys: a changed, an added and a removed key; equal values are not changed", () => {
  const keys = changedKeys('{"a":{"b":"1","c":"2"},"d":"x"}', '{"a":{"b":"9","c":"2","e":"3"}}');
  assert.deepEqual(keys.sort(), ["a.b", "a.e", "d"]);
  assert.ok(keyLiterals('useTranslations("a"); t(`a.${x}`)').has("a"));
});

test("a page file selects only the specs that open that page", () => {
  const root = tree({ ...APP, ...SPECS });
  const res = run(root, ["frontend/components/Pin.jsx"], { map: "\n" });
  assert.equal(res.mode, "selected");
  assert.deepEqual(res.specs, ["e2e/flows/10-map.spec.ts"]);
});

test("a shared component selects every page that imports it, through [slug] too", () => {
  const root = tree({ ...APP, ...SPECS });
  const res = run(root, ["frontend/lib/fmt.js"], { map: "\n" });
  assert.deepEqual(res.specs, ["e2e/flows/10-map.spec.ts", "e2e/flows/12-biz.spec.ts", "e2e/flows/13-home.spec.ts"]);
});

test("a recorded path counts as much as a written one", () => {
  const root = tree({ ...APP, ...SPECS });
  const map = '{"spec":"e2e/flows/14-a.spec.ts","kind":"rsc","path":"/he/map"}\n';
  const res = run(root, ["frontend/components/Pin.jsx"], { map });
  assert.deepEqual(res.specs, ["e2e/flows/10-map.spec.ts", "e2e/flows/14-a.spec.ts"]);
  assert.equal(readRouteMap('{"spec":"s","kind":"api","path":"/api/x"}\n').size, 0);
});

test("the root layout, backend and config run the full suite", () => {
  const root = tree({ ...APP, ...SPECS });
  assert.equal(run(root, ["frontend/components/Footer.jsx"], { map: "\n" }).mode, "full");
  assert.equal(run(root, ["backend/app/routers/x.py"], { map: "\n" }).mode, "full");
  assert.equal(run(root, ["frontend/next.config.js"], { map: "\n" }).mode, "full");
});

test("a component no page imports runs the full suite (its users are unknown)", () => {
  const root = tree({ ...APP, ...SPECS });
  const res = run(root, ["frontend/components/Orphan.jsx"], { map: "\n" });
  assert.equal(res.mode, "full");
  assert.match(res.reasons.at(-1), /no page imports it/);
});

test("no route map means the full suite", () => {
  const root = tree({ ...APP, ...SPECS });
  assert.equal(run(root, ["frontend/components/Pin.jsx"], { map: null }).mode, "full");
});

test("a message key maps to the page that names its namespace; an unknown key runs everything", () => {
  const root = tree({ ...APP, ...SPECS });
  const he = "frontend/messages/he.json";
  const ok = run(root, [he], { map: "\n", base: { [he]: JSON.stringify({ about: { title: "old" }, ghost: { x: "1" } }) } });
  assert.deepEqual(ok.specs, ["e2e/flows/11-about.spec.ts"]);
  const bad = run(root, [he], { map: "\n", base: { [he]: JSON.stringify({ about: { title: "new" }, ghost: { x: "0" } }) } });
  assert.equal(bad.mode, "full");
  assert.match(bad.reasons.at(-1), /ghost\.x/);
});

test("e2e files: a spec selects itself, a helper selects its importers, unit tests select nothing", () => {
  const root = tree({ ...APP, ...SPECS, "frontend/__tests__/x.test.js": "" });
  assert.deepEqual(run(root, ["frontend/e2e/flows/11-about.spec.ts"]).specs, ["e2e/flows/11-about.spec.ts"]);
  assert.deepEqual(run(root, ["frontend/e2e/flows/_helper.ts"]).specs, ["e2e/flows/10-map.spec.ts"]);
  assert.equal(run(root, ["frontend/__tests__/x.test.js"]).mode, "none");
  assert.equal(run(root, ["docs/x.md"]).mode, "none");
});

test("over half the specs selected runs the full suite", () => {
  const root = tree({ ...APP, ...SPECS });
  const res = run(root, ["frontend/app/[locale]/contact/page.js"], { map: "\n" });
  assert.equal(res.mode, "selected");
  assert.equal(res.specs.length, 3);
  const many = tree({ ...APP, ...SPECS, "frontend/e2e/flows/17-d.spec.ts": 'goto("/contact")' });
  assert.equal(run(many, ["frontend/app/[locale]/contact/page.js"], { map: "\n" }).mode, "full");
});

test("shard count grows with the selection", () => {
  assert.deepEqual(shardsFor(3), [1]);
  assert.deepEqual(shardsFor(20), [1, 2]);
  assert.deepEqual(shardsFor(40), [1, 2, 3, 4]);
});

test("real repo: the /map page selects the map spec and not the password-policy spec", () => {
  const res = select({ repo: REPO, changed: ["frontend/app/[locale]/map/page.js"], routeMap: "\n", baseText: () => null });
  assert.equal(res.mode, "selected");
  assert.ok(res.specs.includes("e2e/flows/05-map-navigation.spec.ts"), res.specs.join(" "));
  assert.ok(!res.specs.includes("e2e/flows/11-password-policy.spec.ts"));
  const footer = select({ repo: REPO, changed: ["frontend/components/Footer.jsx"], routeMap: "\n", baseText: () => null });
  assert.equal(footer.mode, "full");
});

test("a spec name with a space or a newline never reaches the output: the full suite runs", () => {
  const root = tree({ ...APP, ...SPECS, "frontend/e2e/flows/a b.spec.ts": 'goto("/map")' });
  const res = run(root, ["frontend/e2e/flows/a b.spec.ts"]);
  assert.equal(res.mode, "full");
  assert.deepEqual(res.specs, []);
});

// Fresh-review findings, 15/12 (PR #6634): each of these used to give
// `none` or a partial `selected` while a spec that covers the change was left out.
test("root files the E2E job runs or builds from run the full suite", () => {
  const root = tree({ ...APP, ...SPECS });
  for (const f of ["scripts/e2e/seed.sh", "public/x.png", "package-lock.json", "scripts/ci/e2e-select-specs.mjs"]) {
    assert.equal(run(root, [f], { map: "x" }).mode, "full", f);
  }
  assert.equal(run(root, ["scripts/checks/other.sh"], { map: "x" }).mode, "none");
});

test("a library the middleware imports runs the full suite", () => {
  const root = tree({ ...APP, ...SPECS, "frontend/middleware.js": 'import { r } from "./lib/routes";\n', "frontend/lib/routes.js": "export const r = 1;\n" });
  const res = run(root, ["frontend/lib/routes.js"], { map: "x" });
  assert.equal(res.mode, "full");
  assert.match(res.reasons.at(-1), /middleware/);
});

test("an e2e data file (baseline, fixture, css) runs the full suite", () => {
  const root = tree({ ...APP, ...SPECS, "frontend/e2e/visual/parity.css": "a{}\n", "frontend/e2e/visual/fixtures/f.json": "{}" });
  assert.equal(run(root, ["frontend/e2e/visual/parity.css"], { map: "x" }).mode, "full");
  assert.equal(run(root, ["frontend/e2e/visual/fixtures/f.json"], { map: "x" }).mode, "full");
});

test("a route handler, changed or reached, runs the full suite", () => {
  const root = tree({ ...APP, ...SPECS, "frontend/app/og/[file]/route.js": 'import { fmt } from "@/lib/fmt";\n' });
  assert.equal(run(root, ["frontend/app/og/[file]/route.js"], { map: "x" }).mode, "full");
  assert.equal(run(root, ["frontend/lib/fmt.js"], { map: "x" }).mode, "full");
});

test("a spec outside CI's testMatch is never selected", () => {
  const root = tree({ ...APP, ...SPECS, "frontend/e2e/rtl.spec.ts": 'test("x", async ({ page }) => { await page.goto("/"); });\n' });
  const res = run(root, ["frontend/e2e/rtl.spec.ts"], { map: "x" });
  assert.equal(res.mode, "none");
  assert.deepEqual(res.specs, []);
});
