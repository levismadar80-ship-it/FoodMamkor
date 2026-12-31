import assert from "node:assert/strict";
import { test } from "node:test";
import { judge, neverRan, parseList, toMarkdown, unloaded } from "../e2e-never-ran.mjs";

const skipped = (projectName, description) => ({ projectName, status: "skipped", results: [{ status: "skipped" }], annotations: [{ type: "skip", description }] });
const ran = (projectName, status = "passed") => ({ projectName, status: "expected", results: [{ status }], annotations: [] });
const spec = (file, title, ...tests) => ({ file: `flows/${file}`, line: 7, title, tests });
const report = (...specs) => ({ suites: [{ title: "flows/x.spec.ts", file: "flows/x.spec.ts", specs: specs.slice(0, 1), suites: [{ title: "group", specs: specs.slice(1) }] }] });
const LIST = parseList("# note\nany\t*\tin CI: nightly\tturns\nstaging\t26-x.spec.ts\tno plain-nationwide\tstaging has none\nfile\ttools/a.spec.ts\ttool\tby hand\n");

test("a password the job never had: skipped on every device is found", () => {
  const { total, never } = neverRan(report(
    spec("19-publish.spec.ts", "approve", skipped("desktop", "SMOKE_ADMIN_EMAIL not configured"), skipped("mobile", "single-project guard")),
    spec("02-search.spec.ts", "phone only", skipped("desktop", "phone only"), ran("mobile")),
  ));
  assert.equal(total, 2);
  assert.deepEqual(never.map((t) => t.file), ["19-publish.spec.ts"]);
  assert.equal(judge(never, LIST, "local").offenders.length, 1);
});

test("one device in another part of the report counts as run, a failed test too", () => {
  const { total, never } = neverRan({ suites: [
    { specs: [spec("a.spec.ts", "t", skipped("desktop", "phone only"))] },
    { specs: [spec("a.spec.ts", "t", ran("mobile", "failed"))] },
  ] });
  assert.deepEqual([total, never.length], [1, 0]);
});

test("a listed reason passes, only where the list says", () => {
  const { never } = neverRan(report(
    spec("88-focus.spec.ts", "/terms", skipped("desktop", "in CI: nightly, one seventh"), skipped("mobile", "one width")),
    spec("26-x.spec.ts", "nationwide", skipped("desktop", "no plain-nationwide producer"), skipped("mobile", "no plain-nationwide producer")),
    spec("27-y.spec.ts", "another file", skipped("desktop", "no plain-nationwide producer")),
  ));
  assert.deepEqual(judge(never, LIST, "staging").offenders.map((t) => t.file), ["27-y.spec.ts"]);
  assert.deepEqual(judge(never, LIST, "local").offenders.map((t) => t.file), ["26-x.spec.ts", "27-y.spec.ts"]);
});

test("a skip with no reason is never approved", () => {
  const { never } = neverRan(report(spec("a.spec.ts", "t", { projectName: "desktop", results: [], annotations: [{ type: "skip" }] })));
  assert.deepEqual(judge(never, LIST, "local").offenders.map((t) => [...t.reasons]), [["(no reason given)"]]);
});

test("a spec outside the loaded folders is found, unless the list names it", () => {
  assert.deepEqual(unloaded(["flows/a.spec.ts", "golden/b.spec.ts", "tools/a.spec.ts", "rtl.spec.ts"], LIST), ["rtl.spec.ts"]);
});

test("a row without its why is refused", () => {
  assert.throws(() => parseList("any\t*\tphone only"), /four columns/);
});

test("the summary counts what ran, what may not and what should have", () => {
  const { total, never } = neverRan(report(spec("a.spec.ts", "t", skipped("desktop", "no password")), spec("b.spec.ts", "u", ran("desktop"))));
  const text = toMarkdown({ total, ...judge(never, LIST, "local"), lost: ["rtl.spec.ts"] });
  assert.match(text, /2 browser tests: 1 ran, 0 did not and may not, 2 did not and should have/);
  assert.match(text, /a\.spec\.ts › t \| no password/);
  assert.match(text, /frontend\/e2e\/rtl\.spec\.ts/);
});

test("a run that stopped after its failures: what it never came to is counted, not blamed", () => {
  const unreached = { projectName: "desktop", results: [], annotations: [] };
  const made = () => report(spec("a.spec.ts", "fails", ran("desktop", "failed")), spec("b.spec.ts", "after the stop", unreached), spec("c.spec.ts", "t", skipped("desktop", "no password")));
  const stopped = neverRan({ ...made(), stats: { unexpected: 15 } });
  assert.deepEqual([stopped.cut, stopped.never.map((t) => t.file)], [1, ["c.spec.ts"]]);
  assert.match(toMarkdown({ ...stopped, ...judge(stopped.never, LIST, "local"), lost: [] }), /before 1 more tests/);
  // In a run with no failure nothing stopped it, so a test with no result is still found.
  assert.equal(neverRan({ ...made(), stats: { unexpected: 0 } }).never.length, 2);
});
