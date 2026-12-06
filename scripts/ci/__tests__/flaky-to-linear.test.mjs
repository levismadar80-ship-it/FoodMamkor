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

import { collectFlaky, run, cardTitle, dueDate, FIND_OPEN, CREATE, COMMENT, linearGql } from "../flaky-to-linear.mjs";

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

function fakeLinear(openByNeedle = {}) {
  const calls = [];
  let n = 100;
  const gql = async (query, variables) => {
    calls.push({ query, variables });
    if (query === FIND_OPEN) return { issues: { nodes: openByNeedle[variables.needle] ?? [] } };
    if (query === CREATE) return { issueCreate: { success: true, issue: { identifier: `MEH-${++n}`, url: "u" } } };
    if (query === COMMENT) return { commentCreate: { success: true } };
    throw new Error("unexpected query");
  };
  return { gql, calls };
}

const NOW = new Date("2026-12-06T12:00:00Z");

test("run: an open card gets a comment, a new key gets a card due in 14 days", async () => {
  const entries = collectFlaky(REPORT);
  const { gql, calls } = fakeLinear({ "admin-users-reviews-categories.spec.ts:399": [{ id: "x", identifier: "MEH-4335", title: "E2E flaky: admin-users-reviews-categories.spec.ts:399 [mobile] …" }] });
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

test("linearGql: a GraphQL error is thrown, not swallowed", async () => {
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ errors: [{ message: "bad" }] }) });
  await assert.rejects(linearGql("k", fetchImpl)("q", {}), /bad/);
});

test("cardTitle and dueDate", () => {
  assert.equal(cardTitle({ key: "a.spec.ts:1", projects: [], title: "x" }), "E2E flaky: a.spec.ts:1 x [GREEN · e2e]");
  assert.equal(dueDate(new Date("2026-12-31T23:00:00Z")), "2027-01-14");
});
