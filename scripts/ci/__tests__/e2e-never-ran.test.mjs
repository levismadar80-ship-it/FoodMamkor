// Self-test of scripts/ci/e2e-never-ran.mjs: node --test scripts/ci/__tests__/e2e-never-ran.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { ELSEWHERE, NIGHT_TURN, neverRan } from "../e2e-never-ran.mjs";

const spec = (file, title, statuses, tags = []) => ({ file, title, tags, tests: statuses.map((status) => ({ status })) });
const report = (...specs) => ({ suites: specs.map((s) => ({ title: s.file, file: s.file, specs: [s] })) });
const titles = (r) => neverRan(r).map((t) => t.title);

test("a test skipped in every project is named", () => {
  assert.deepEqual(titles(report(spec("flows/19.spec.ts", "publish", ["skipped", "skipped"]))), ["publish"]);
});

test("one project that ran it is enough, also from another shard", () => {
  assert.deepEqual(titles(report(spec("a.spec.ts", "x", ["skipped", "expected"]))), []);
  assert.deepEqual(titles(report(spec("a.spec.ts", "x", ["skipped"]), spec("a.spec.ts", "x", ["unexpected"]))), []);
});

test("two tests of one name in different describes are two tests", () => {
  const r = { suites: [{ title: "a.spec.ts", file: "a.spec.ts", suites: [
    { title: "owner", file: "a.spec.ts", specs: [spec("a.spec.ts", "opens", ["skipped"])] },
    { title: "guest", file: "a.spec.ts", specs: [spec("a.spec.ts", "opens", ["expected"])] },
  ] }] };
  assert.deepEqual(titles(r), ["owner › opens"]);
});

test("the nightly tag and the named specs are left out", () => {
  assert.deepEqual(titles(report(
    spec("93.spec.ts", "bags", ["skipped"], ["example"]),
    spec("flows/82-random-taps.spec.ts", "/about", ["skipped"]),
  )), []);
});

test("a page that waits for its night is left out, and any other skip is named", () => {
  const skipped = (title, description) => ({ ...spec("any.spec.ts", title, []), tests: [{ status: "skipped", annotations: [{ type: "skip", description }] }] });
  assert.deepEqual(titles(report(skipped("/about", NIGHT_TURN), skipped("/cart", "no login"))), ["/cart"]);
});

test("the reason is the one the specs give", () => {
  const source = readFileSync(new URL("../../../frontend/e2e/flows/_every-page.ts", import.meta.url), "utf8");
  assert.ok(source.includes(`NOT_TONIGHT = "${NIGHT_TURN}"`));
});

test("every spec on the list exists", () => {
  for (const file of Object.keys(ELSEWHERE)) {
    assert.ok(existsSync(new URL(`../../../frontend/e2e/flows/${file}`, import.meta.url)), file);
  }
});
