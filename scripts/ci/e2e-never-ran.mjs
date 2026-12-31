#!/usr/bin/env node
/**
 * Purpose:  Fail a full E2E run that holds a test nobody ran: skipped in every
 *           project of every shard, and not on the short list of specs that
 *           run at night.
 *
 * WHY (MEH-4467, 29/12/2026). «A new business signs up, is approved and shows on
 * the site» was skipped in every run for months: it waited for two variables no
 * job passes. So did 9 more tests. The run was green, and a skip count of 1,595
 * says nothing about which. The ratchet on `test.skip` (e2e-self-skip-ratchet)
 * counts lines in the code; this reads what happened.
 *
 * Usage: node scripts/ci/e2e-never-ran.mjs <merged results.json>
 * Does NOT: judge a run of selected specs or of one project (pass it the merged
 *           report of a full Chromium run only).
 */
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";

/** Tests with this tag run in the nightly «Every form» job, on the example data. */
const NIGHTLY_TAG = "example";

/**
 * The reason a page waits for its turn at night: NOT_TONIGHT in
 * frontend/e2e/flows/_every-page.ts. Read from the skip itself and not from a
 * list of files: two specs that took turns after the list was written turned a
 * run with no failed test red (31/12/2026).
 */
export const NIGHT_TURN = "in CI: nightly, one seventh of the pages a night";

/** Spec file → why no test of it need run here. This list only gets shorter. */
export const ELSEWHERE = {
  "82-random-taps.spec.ts": "nightly: random taps, a new seed each night",
};

/** Every spec of a Playwright JSON report as {file, title, tags, ran, atNight}, projects and shards joined. */
export function collect(report) {
  const byKey = new Map();
  const walk = (suite, titles) => {
    for (const spec of suite.specs ?? []) {
      const file = spec.file ?? suite.file ?? "";
      const title = [...titles, spec.title].join(" › ");
      const key = `${file} › ${title}`;
      const entry = byKey.get(key) ?? { file, title, tags: spec.tags ?? [], ran: false, atNight: false };
      if ((spec.tests ?? []).some((t) => t.status !== "skipped")) entry.ran = true;
      if ((spec.tests ?? []).some((t) => (t.annotations ?? []).some((a) => a.type === "skip" && a.description === NIGHT_TURN))) entry.atNight = true;
      byKey.set(key, entry);
    }
    for (const child of suite.suites ?? []) walk(child, child.title === child.file ? titles : [...titles, child.title]);
  };
  for (const suite of report.suites ?? []) walk(suite, []);
  return [...byKey.values()];
}

/** The tests that ran nowhere and have no known place to run. */
export function neverRan(report, elsewhere = ELSEWHERE) {
  return collect(report).filter(
    (t) => !t.ran && !t.atNight && !t.tags.some((tag) => tag.replace(/^@/, "") === NIGHTLY_TAG) && !(basename(t.file) in elsewhere),
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = JSON.parse(readFileSync(process.argv[2], "utf8"));
  const all = collect(report);
  if (all.length === 0) {
    console.log("::error::e2e-never-ran: the report holds no tests, so nothing was checked.");
    process.exit(1);
  }
  const found = neverRan(report);
  for (const t of found) console.log(`::error::never ran, skipped in every project: ${t.file} › ${t.title}`);
  console.log(`e2e-never-ran: ${all.length} tests, ${found.length} that nobody ran.`);
  if (found.length) console.log("Give the test what it waits for, or remove its skip (testing.md). A nightly-only test carries EXAMPLE from axe-routes.ts.");
  process.exit(found.length ? 1 : 0);
}
