import assert from "node:assert/strict";
import { test } from "node:test";
import { causeOf, groupByCause, toMarkdown } from "../e2e-failure-causes.mjs";

const HYDRATION = (page) =>
  `Error: Load guard (MEH-3809) — 1 problem(s) while this test's pages loaded:\n\n  - hydration mismatch — pageerror: Minified React error #418; visit https://react.dev/errors/418?args[]=text for more (${page})\n  A real bug gets a card.`;
const spec = (file, title, status, message, projectName = "desktop") => ({
  file: `flows/${file}`, line: 7, title,
  tests: [{ projectName, status, results: [{ status: "failed", error: { message } }, ...(status === "flaky" ? [{ status: "passed" }] : [])] }],
});
const report = (...specs) => ({ suites: [{ specs: specs.slice(0, 1), suites: [{ specs: specs.slice(1) }] }] });

test("one fault on three pages is one cause, and it comes first", () => {
  const groups = groupByCause(report(
    spec("a.spec.ts", "alone", "unexpected", "Error: expect(locator).toBeVisible() failed\nLocator: getByRole('dialog')"),
    spec("05-map.spec.ts", "map", "unexpected", HYDRATION("/map")),
    spec("26-shop.spec.ts", "shop", "unexpected", HYDRATION("/ruach-hasadeh")),
    spec("31-saved.spec.ts", "saved", "flaky", HYDRATION("/favorites")),
  ));
  assert.equal(groups.length, 2);
  assert.deepEqual([groups[0].failed, groups[0].flaky], [2, 1]);
  assert.match(groups[0].cause, /^hydration mismatch — pageerror: Minified React error #418/);
});

test("the page, the id and the number are not part of the cause; what was looked for is", () => {
  const at = (page, n) => `Error: ${page} did not crash\n\nLocator:  getByRole('heading')\nExpected: 0\nReceived: ${n}`;
  assert.equal(causeOf(at("/group-buys/5233db7f-65ec-4ac8-b7cf-bddf535b1e36", 1)), causeOf(at("/ruach-hasadeh", 2)));
  assert.notEqual(
    causeOf("Error: expect(locator).toBeVisible() failed\nLocator: getByTestId('a')"),
    causeOf("Error: expect(locator).toBeVisible() failed\nLocator: getByTestId('b')"),
  );
});

test("a refusal for too many requests and a server fault are two causes", () => {
  const answered = (status) => `Error: GET /producers must respond 2xx — got ${status}`;
  assert.notEqual(causeOf(answered(429)), causeOf(answered(500)));
});

test("colour codes do not split a cause, and a missing text is said", () => {
  assert.equal(causeOf("\u001b[31mError: x\u001b[39m"), causeOf("Error: x"));
  assert.equal(causeOf(undefined), "(no error text in the report)");
});

test("a green run prints nothing; a pipe in an error keeps the table whole", () => {
  assert.equal(toMarkdown(groupByCause(report({ ...spec("a.spec.ts", "t", "expected", "") }))), "");
  const [row] = toMarkdown(groupByCause(report(spec("a.spec.ts", "t", "unexpected", "Error: a | b")))).split("\n").filter((l) => l.startsWith("| 1"));
  assert.match(row, /a \\\| b/);
});
