/**
 * node --test suite for scripts/ci/flaky-to-linear.mjs (MEH-4374). No network:
 * Linear goes through an injected fake that dispatches on the exported
 * GraphQL documents.
 *
 * The report fixture has the shape Playwright 1.65's json reporter writes
 * (suites → nested suites → specs → tests → results); its keys were read off a
 * real report produced locally on 06/12 by a deliberately flaky scratch spec.
 * Expected values live in the fixture (`EXPECT`), not in the run's output.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { collectFlaky, run, cardTitle, cardBody, dueDate, keyInTitle, readEntries, FIND_OPEN, CREATE, COMMENT, linearGql } from "../flaky-to-linear.mjs";
import { entryFor } from "../vitest-flaky-reporter.mjs";

const result = (status, message) => ({ status, ...(message ? { error: { message } } : {}) });
const t = (projectName, status, results) => ({ projectName, status, results });

const REPORT = {
  suites: [
    {
      title: "flows/58-back-keeps-the-list.spec.ts",
      file: "flows/58-back-keeps-the-list.spec.ts",
      specs: [],
      suites: [
        {
          title: "/: Back from a business page",
          file: "flows/58-back-keeps-the-list.spec.ts",
          specs: [
            {
              title: "keeps the list",
              file: "flows/58-back-keeps-the-list.spec.ts",
              line: 61,
              tests: [
                t("mobile", "flaky", [result("failed", "\u001b[31mError: flash seen\u001b[39m\nat line 80"), result("passed")]),
                t("desktop", "flaky", [result("timedOut", "Timeout 30000ms"), result("passed")]),
              ],
            },
            {
              title: "stable test",
              file: "flows/58-back-keeps-the-list.spec.ts",
              line: 90,
              tests: [t("mobile", "expected", [result("passed")])],
            },
          ],
        },
      ],
    },
    {
      title: "flows/manual/admin-users-reviews-categories.spec.ts",
      file: "flows/manual/admin-users-reviews-categories.spec.ts",
      specs: [
        {
          title: "page size resets to page 1",
          file: "flows/manual/admin-users-reviews-categories.spec.ts",
          line: 399,
          tests: [
            t("mobile", "flaky", [result("failed", "CLS 0.325"), result("passed")]),
            t("desktop", "unexpected", [result("failed", "real failure"), result("failed", "real failure")]),
          ],
        },
      ],
    },
  ],
};

const EXPECT = {
  keys: ["58-back-keeps-the-list.spec.ts:61", "admin-users-reviews-categories.spec.ts:399"],
  projects61: ["mobile", "desktop"],
  error61: "Error: flash seen\nat line 80",
};

test("collectFlaky: one entry per spec:line, projects merged, only status flaky, ANSI stripped", () => {
  const got = collectFlaky(REPORT);
  assert.deepEqual(got.map((e) => e.key), EXPECT.keys);
  assert.deepEqual(got[0].projects, EXPECT.projects61);
  assert.equal(got[0].error, EXPECT.error61);
  // `unexpected` (a real failure) is not flaky: the 399 entry holds mobile only.
  assert.deepEqual(got[1].projects, ["mobile"]);
});

test("collectFlaky: a report with no flaky test gives no entry", () => {
  assert.deepEqual(collectFlaky({ suites: [{ specs: [{ line: 1, file: "a.spec.ts", tests: [t("m", "expected", [])] }] }] }), []);
});

// Emulates Linear's `title: { contains }`: substring match, so a key is also
// found inside a longer line number, as the real API would.
function fakeLinear(openCards = [], failOn = null) {
  const calls = [];
  let n = 100;
  const gql = async (query, variables) => {
    calls.push({ query, variables });
    if (failOn && JSON.stringify(variables).includes(failOn)) throw new Error("Linear API 500");
    if (query === FIND_OPEN) return { issues: { nodes: openCards.filter((c) => c.title.includes(variables.needle)) } };
    if (query === CREATE) return { issueCreate: { success: true, issue: { identifier: `MEH-${++n}`, url: "u" } } };
    if (query === COMMENT) return { commentCreate: { success: true } };
    throw new Error("unexpected query");
  };
  return { gql, calls };
}

const NOW = new Date("2026-12-06T12:00:00Z");

test("run: an open card gets a comment, a new key gets a card due in 14 days", async () => {
  const entries = collectFlaky(REPORT);
  const { gql, calls } = fakeLinear([{ id: "x", identifier: "MEH-4335", title: "E2E flaky: admin-users-reviews-categories.spec.ts:399 [mobile] …" }]);
  const out = await run({ entries, gql, team: "T", runUrl: "https://run/1", now: NOW, log: () => {} });
  assert.deepEqual(out.commented, ["MEH-4335"]);
  assert.deepEqual(out.created, ["MEH-101"]);
  const create = calls.find((c) => c.query === CREATE).variables.input;
  assert.equal(create.dueDate, "2026-12-20");
  assert.equal(create.teamId, "T");
  assert.equal(create.priority, 2);
  assert.match(create.title, /^E2E flaky: 58-back-keeps-the-list\.spec\.ts:61 \[mobile, desktop\] keeps the list/);
  assert.match(create.description, /https:\/\/run\/1/);
  assert.match(create.description, /Error: flash seen/);
  assert.equal(calls.find((c) => c.query === COMMENT).variables.input.issueId, "x");
});

test("run: no more than maxNew new cards; the rest are skipped, not lost", async () => {
  const entries = collectFlaky(REPORT);
  const { gql } = fakeLinear();
  const out = await run({ entries, gql, team: "T", maxNew: 1, now: NOW, log: () => {} });
  assert.equal(out.created.length, 1);
  assert.deepEqual(out.skipped, [EXPECT.keys[1]]);
});

test("run: dry (no key) calls nothing and plans every entry", async () => {
  const entries = collectFlaky(REPORT);
  const out = await run({ entries, gql: null, dry: true, log: () => {} });
  assert.deepEqual(out.planned, EXPECT.keys);
});

test("run: an open card for line 610 is not taken as the card for line 61", async () => {
  const entries = collectFlaky(REPORT).filter((e) => e.key.endsWith(":61"));
  assert.equal(entries.length, 1);
  const { gql } = fakeLinear([{ id: "y", identifier: "MEH-9", title: `E2E flaky: ${entries[0].key}0 [desktop] other` }]);
  const out = await run({ entries, gql, team: "T", now: NOW, log: () => {} });
  assert.deepEqual(out.commented, []);
  assert.deepEqual(out.created, ["MEH-101"]);
});

test("keyInTitle: the key must not continue with a digit", () => {
  assert.equal(keyInTitle("a.spec.ts:39", "E2E flaky: a.spec.ts:39 [desktop] t"), true);
  assert.equal(keyInTitle("a.spec.ts:39", "E2E flaky: a.spec.ts:399 [desktop] t"), false);
  assert.equal(keyInTitle("a.spec.ts:39", "E2E flaky: aXspec.ts:39 t"), false);
});

test("run: a Linear error on one entry does not stop the next", async () => {
  const entries = collectFlaky(REPORT);
  const { gql } = fakeLinear([], EXPECT.keys[0]);
  const out = await run({ entries, gql, team: "T", now: NOW, log: () => {} });
  assert.deepEqual(out.failed, [EXPECT.keys[0]]);
  assert.deepEqual(out.created, ["MEH-101"]);
});

test("linearGql: raw key in Authorization, {query, variables} in the body", async () => {
  let seen;
  const fetchImpl = async (url, init) => {
    seen = { url, init };
    return { ok: true, status: 200, json: async () => ({ data: { ok: 1 } }) };
  };
  assert.deepEqual(await linearGql("lin_api_k", fetchImpl)("q", { a: 1 }), { ok: 1 });
  assert.equal(seen.url, "https://api.linear.app/graphql");
  assert.equal(seen.init.headers.Authorization, "lin_api_k");
  assert.deepEqual(JSON.parse(seen.init.body), { query: "q", variables: { a: 1 } });
});

test("linearGql: a GraphQL error is thrown, not swallowed", async () => {
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ errors: [{ message: "bad" }] }) });
  await assert.rejects(linearGql("k", fetchImpl)("q", {}), /bad/);
});

test("cardTitle and dueDate", () => {
  assert.equal(cardTitle({ key: "a.spec.ts:1", projects: [], title: "x" }), "E2E flaky: a.spec.ts:1 x [GREEN · e2e]");
  assert.equal(dueDate(new Date("2026-12-31T23:00:00Z")), "2027-01-14");
});

// MEH-4763: vitest flakes arrive as entries (vitest-flaky-reporter.mjs output).
const VITEST_ENTRY = {
  kind: "vitest",
  key: "StructuralLintRules.test.js:41",
  file: "__tests__/StructuralLintRules.test.js",
  line: 41,
  title: "structural lint > rule set",
  projects: [],
  error: "passed on attempt 2 (retry 1 in the merge queue)",
};

test("readEntries: merges shard files, one entry per key, rejects a non-array", () => {
  const files = { a: JSON.stringify([VITEST_ENTRY]), b: JSON.stringify([VITEST_ENTRY, { ...VITEST_ENTRY, key: "X.test.js:9" }]), bad: "{}" };
  const got = readEntries(["a", "b"], (p) => files[p]);
  assert.deepEqual(got.map((e) => e.key), ["StructuralLintRules.test.js:41", "X.test.js:9"]);
  assert.throws(() => readEntries(["bad"], (p) => files[p]), /JSON array/);
});

test("vitest entry: its own title prefix and a vitest repro line", () => {
  assert.equal(cardTitle(VITEST_ENTRY), "Unit flaky: StructuralLintRules.test.js:41 structural lint > rule set [GREEN · vitest]");
  const body = cardBody(VITEST_ENTRY, "https://run");
  assert.match(body, /npx vitest run __tests__\/StructuralLintRules\.test\.js --retry=0/);
  assert.doesNotMatch(body, /playwright/);
});

test("entryFor: only a test vitest marks flaky becomes an entry", () => {
  const tc = (diag) => ({
    name: "rule set",
    fullName: "structural lint > rule set",
    module: { moduleId: "/repo/frontend/__tests__/StructuralLintRules.test.js" },
    location: { line: 41, column: 3 },
    diagnostic: () => diag,
  });
  assert.equal(entryFor(tc({ flaky: false, retryCount: 0 }), "/repo/frontend"), null);
  assert.equal(entryFor(tc(undefined), "/repo/frontend"), null);
  assert.deepEqual(entryFor(tc({ flaky: true, retryCount: 1 }), "/repo/frontend"), VITEST_ENTRY);
});

test("a test close to its time limit gets a card that asks to shorten it", async () => {
  const slow = {
    key: "test_a.py: test_reads_all",
    file: "tests/test_a.py",
    title: "test_reads_all",
    kind: "slow-pytest",
    projects: [],
    error: "usual 44.0s, longest 59.0s, limit 60s, 10 runs",
  };
  assert.equal(cardTitle(slow), "Slow test: test_a.py: test_reads_all [GREEN · tests]");
  const body = cardBody(slow, "https://run");
  assert.match(body, /usual 44\.0s, longest 59\.0s, limit 60s/);
  assert.match(body, /pytest tests\/test_a\.py/);
  assert.doesNotMatch(body, /flaky|playwright/);

  // An open card of another test whose name only starts the same is not its card.
  const asked = [];
  const cards = (title) => async (query, variables) => {
    asked.push([query, variables]);
    if (query === FIND_OPEN) return { issues: { nodes: [{ id: "1", identifier: "MEH-1", title }] } };
    if (query === CREATE) return { issueCreate: { success: true, issue: { identifier: "MEH-2", url: "u" } } };
    return { commentCreate: { success: true } };
  };
  const log = () => {};
  const other = await run({ entries: [slow], gql: cards("Slow test: test_a.py: test_reads_all_twice"), team: "t", log });
  assert.deepEqual(other.created, ["MEH-2"]);
  const same = await run({ entries: [slow], gql: cards(cardTitle(slow)), team: "t", log });
  assert.deepEqual([same.commented, same.created], [["MEH-1"], []]);
  assert.match(asked.at(-1)[1].input.body, /עדיין איטית: usual 44/);
});

test("a CI job close to its limit gets a card that names the job and no test command", () => {
  const job = {
    key: "e2e.yml: Playwright E2E (WebKit core)",
    file: ".github/workflows/e2e.yml",
    title: "Playwright E2E (WebKit core)",
    kind: "slow-job",
    projects: [],
    error: "usual 28 min, longest 29 min, limit 30 min, 8 runs",
  };
  const body = cardBody(job, "https://run");
  assert.match(body, /לקצר את הריצה הזאת/);
  assert.match(body, /usual 28 min/);
  assert.doesNotMatch(body, /pytest|vitest run/);
});

test("a scheduled workflow that stopped running gets a card of its own sort", () => {
  const e = { key: "stale.yml", file: ".github/workflows/stale.yml", title: "stale.yml", kind: "missed-schedule", projects: [], error: "last scheduled run 01/12/2026" };
  assert.equal(cardTitle(e), "Scheduled run missing: stale.yml [GREEN · ci]");
  assert.match(cardBody(e, "https://run"), /last scheduled run 01\/12\/2026/);
});

test("the closest to its limit comes first, and a longer name is another test", () => {
  const e = (key, share) => ({ key, share, kind: "slow-vitest" });
  const list = JSON.stringify([e("a", 0.6), e("b", 0.9), { key: "c", kind: "vitest" }]);
  assert.deepEqual(readEntries(["x"], () => list).map((x) => x.key), ["b", "a", "c"]);
  const long = "Slow test: X.test.jsx: shows menu when closed [GREEN · tests]";
  assert.equal(keyInTitle("X.test.jsx: shows menu", long, true), false);
  assert.equal(keyInTitle("X.test.jsx: shows menu when closed", long, true), true);
});
