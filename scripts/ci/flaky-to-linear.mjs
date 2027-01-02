#!/usr/bin/env node
/**
 * MEH-4374 — one Linear card per flaky E2E test, opened by CI.
 *
 * Since MEH-2972 a test that passes only on retry no longer fails a staging or
 * nightly run; `e2e-report` prints a warning, and testing.md says every warning
 * becomes a card the same day. A warning nobody reads opens no card (Sapir,
 * 06/12: «אני לא יודעת שזה נוצר»), so this script opens it.
 *
 * Usage: node scripts/ci/flaky-to-linear.mjs <merged results.json>
 *        node scripts/ci/flaky-to-linear.mjs --entries <flaky.json>...   (MEH-4763:
 *        vitest flakes from scripts/ci/vitest-flaky-reporter.mjs, already one
 *        entry per test, kind "vitest"; and tests close to their time limit
 *        from scripts/ops/slow_tests.py, kind "slow-pytest" / "slow-vitest" / "slow-job" / "missed-schedule")
 * Env:   LINEAR_API_KEY (absent → dry run: prints what it would do, exit 0)
 *        LINEAR_TEAM_ID, RUN_URL (link to the GitHub run), MAX_NEW (default 5)
 *
 * One entry per spec file:line, projects merged. An open card whose title
 * holds `<basename>:<line>` gets a comment with the run link; otherwise a new
 * card, due in 14 days, priority High. At most MAX_NEW new cards per run: the
 * Linear workspace has an issue limit (memory: linear-free-issue-limit).
 */

import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";

export const LINEAR_URL = "https://api.linear.app/graphql";
export const DUE_DAYS = 14;

/** Walk a Playwright JSON report and return one entry per flaky spec:line. */
export function collectFlaky(report) {
  const byKey = new Map();
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests ?? []) {
        if (t.status !== "flaky") continue;
        const file = spec.file ?? suite.file ?? "";
        const key = `${basename(file)}:${spec.line}`;
        const failed = (t.results ?? []).find((r) => r.status !== "passed" && r.status !== "skipped");
        const error = failed?.error?.message ?? failed?.errors?.[0]?.message ?? "";
        const entry = byKey.get(key) ?? { key, file, line: spec.line, title: spec.title, projects: [], error: "" };
        if (t.projectName && !entry.projects.includes(t.projectName)) entry.projects.push(t.projectName);
        if (!entry.error && error) entry.error = stripAnsi(error).split("\n").slice(0, 12).join("\n");
        byKey.set(key, entry);
      }
    }
    for (const child of suite.suites ?? []) walk(child);
  };
  for (const s of report.suites ?? []) walk(s);
  return [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key));
}

export function stripAnsi(s) {
  // eslint-disable-next-line no-control-regex
  return s.replace(/\u001b\[[0-9;]*m/g, "");
}

const isSlow = (e) => e.kind?.startsWith("slow-") ?? false;
const isMissed = (e) => e.kind === "missed-schedule";
const isWatch = (e) => isSlow(e) || isMissed(e); // from slow_tests.py

export function cardTitle(e) {
  const projects = e.projects.length ? ` [${e.projects.join(", ")}]` : "";
  if (isMissed(e)) return `Scheduled run missing: ${e.key} [GREEN · ci]`;
  if (isSlow(e)) return `Slow test: ${e.key} [GREEN · tests]`;
  if (e.kind === "vitest") return `Unit flaky: ${e.key} ${e.title} [GREEN · vitest]`.slice(0, 250);
  return `E2E flaky: ${e.key}${projects} ${e.title} [GREEN · e2e]`.slice(0, 250);
}

export function cardBody(e, runUrl) {
  if (isMissed(e)) return missedBody(e, runUrl);
  if (isSlow(e)) return slowBody(e, runUrl);
  return [
    "## מטרה",
    "",
    "לתקן מהשורש את הבדיקה הזאת, שעברה רק בניסיון חוזר (MEH-4365). בלי retries נוספים ובלי timeout ארוך יותר.",
    "",
    "## הבעיה / הקשר",
    "",
    `\`${e.file}:${e.line}\` «${e.title}»${e.projects.length ? `, ${e.projects.join(", ")}` : ""}.`,
    runUrl ? `ריצה: ${runUrl}` : "",
    "",
    "```",
    e.error || "(no error text in the report)",
    "```",
    "",
    e.kind === "vitest"
      ? "נפתח אוטומטית על ידי `scripts/ci/flaky-to-linear.mjs` (MEH-4763): עברה רק בניסיון החוזר בקבוצת התור. איך משחזרים מקומית (מתוך frontend): `npx vitest run " +
        e.file +
        " --retry=0`, כמה פעמים ובעומס (testing-specs.md «vitest: a findBy*…»)."
      : "נפתח אוטומטית על ידי `scripts/ci/flaky-to-linear.mjs` (MEH-4374). איך משחזרים מקומית: `npx playwright test " +
        e.file +
        " --repeat-each=40 --retries=0`.",
  ]
    .filter((l) => l !== null)
    .join("\n");
}

function missedBody(e, runUrl) {
  return [
    "## מטרה",
    "",
    "להחזיר את המשימה המתוזמנת הזאת לרוץ, ולהבין למה הפסיקה.",
    "",
    "## הבעיה / הקשר",
    "",
    `\`${e.file}\` לא רצה לפי הלוח שלה. ריצה שלא התחילה לא נכשלת, ולכן שום התראה אחרת לא רואה אותה:`,
    "",
    "```",
    e.error,
    "```",
    "",
    runUrl ? `נמצאה בריצה: ${runUrl}` : "",
    "",
    "נפתח אוטומטית על ידי `scripts/ops/slow_tests.py` (MEH-4467).",
  ].join("\n");
}

function slowBody(e, runUrl) {
  const isJob = e.kind === "slow-job";
  const run = e.kind === "slow-vitest" ? `cd frontend && npx vitest run ${e.file}` : `python -m pytest ${e.file} --durations=10`;
  return [
    "## מטרה",
    "",
    `לקצר את ${isJob ? "הריצה" : "הבדיקה"} הזאת לפני שהיא נופלת על מגבלת הזמן. בלי להאריך את המגבלה ובלי לבדוק פחות.`,
    "",
    "## הבעיה / הקשר",
    "",
    `\`${e.key}\` בקובץ \`${e.file}\` משתמשת בדרך כלל ${isJob ? "ברוב" : "ביותר מחצי"} ${isJob ? "הזמן" : "מהזמן"} שמותר לה:`,
    "",
    "```",
    e.error,
    "```",
    "",
    runUrl ? `נמצאה בריצה: ${runUrl}` : "",
    "",
    isJob
      ? "קודם בודקים איזה שלב לוקח את הזמן (בעמוד הריצה ב-GitHub). אם אלה הבדיקות עצמן, מקצרים אותן או מחלקים אותן לשתי ריצות במקביל."
      : `איך מודדים מקומית: \`${run}\`. כשהרבה בדיקות איטיות באותה מידה, הסיבה היא בדרך כלל בהכנה המשותפת ולא בבדיקה.`,
    "",
    "נפתח אוטומטית על ידי `scripts/ops/slow_tests.py` (MEH-4467).",
  ].join("\n");
}

export function dueDate(now = new Date()) {
  const d = new Date(now.getTime() + DUE_DAYS * 24 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}

// `whole`: the key is a name and not a line number, so nothing but the title's
// own « [GREEN …]» may follow it.
export function keyInTitle(key, title, whole = false) {
  const esc = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`${esc}${whole ? "(?= \\[|$)" : "(?!\\w)"}`).test(title);
}

export const FIND_OPEN = `query($team: ID!, $needle: String!) {
  issues(first: 25, filter: { team: { id: { eq: $team } }, title: { contains: $needle },
    state: { type: { nin: ["completed", "canceled"] } } }) { nodes { id identifier title } }
}`;
export const CREATE = `mutation($input: IssueCreateInput!) {
  issueCreate(input: $input) { success issue { identifier url } }
}`;
export const COMMENT = `mutation($input: CommentCreateInput!) {
  commentCreate(input: $input) { success }
}`;

/** Read and merge --entries files (vitest reporter output), one entry per key. */
export function readEntries(paths, read = (p) => readFileSync(p, "utf8")) {
  const byKey = new Map();
  for (const p of paths) {
    const list = JSON.parse(read(p));
    if (!Array.isArray(list)) throw new Error(`${p}: expected a JSON array of entries`);
    for (const e of list) if (e && e.key && !byKey.has(e.key)) byKey.set(e.key, { projects: [], error: "", ...e });
  }
  return [...byKey.values()].sort((a, b) => (b.share ?? 0) - (a.share ?? 0) || a.key.localeCompare(b.key));
}

/** Decide and (unless dry) act. `gql(query, variables)` returns `data`. */
export async function run({ entries, gql, team, runUrl, maxNew = 5, dry = false, log = console.log, now }) {
  const out = { commented: [], created: [], skipped: [], planned: [], failed: [] };
  for (const e of entries) {
    if (dry) {
      out.planned.push(e.key);
      log(`dry run (no LINEAR_API_KEY): would open or comment on «${cardTitle(e)}»`);
      continue;
    }
    try {
      // `contains` also matches «a.spec.ts:399» for «a.spec.ts:39»: keep only titles
      // where the key ends there: «a.py: test_x» is not «a.py: test_xy».
      const found = (await gql(FIND_OPEN, { team, needle: e.key })).issues.nodes.filter((n) =>
        keyInTitle(e.key, n.title, isWatch(e)),
      );
      if (found.length) {
        const card = found[0];
        await gql(COMMENT, { input: { issueId: card.id, body: isWatch(e) ? `${isMissed(e) ? "עדיין לא רצה" : "עדיין איטית"}: ${e.error}. ${runUrl || ""}` : `עדיין flaky: ${runUrl || "(no run link)"}` } });
        out.commented.push(card.identifier);
        log(`${e.key}: open card ${card.identifier}, comment added`);
        continue;
      }
      if (out.created.length >= maxNew) {
        out.skipped.push(e.key);
        log(`::warning::${e.key}: not opened, ${maxNew} new cards already this run`);
        continue;
      }
      const res = await gql(CREATE, {
        input: { teamId: team, title: cardTitle(e), description: cardBody(e, runUrl), priority: 2, dueDate: dueDate(now) },
      });
      out.created.push(res.issueCreate.issue.identifier);
      log(`${e.key}: opened ${res.issueCreate.issue.identifier} ${res.issueCreate.issue.url}`);
    } catch (err) {
      // One Linear error must not cost the remaining tests their card.
      out.failed.push(e.key);
      log(`::error::${e.key}: ${err.message}`);
    }
  }
  return out;
}

export function linearGql(apiKey, fetchImpl = fetch) {
  return async (query, variables) => {
    const r = await fetchImpl(LINEAR_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: apiKey },
      body: JSON.stringify({ query, variables }),
    });
    const json = await r.json();
    if (!r.ok || json.errors) throw new Error(`Linear API ${r.status}: ${JSON.stringify(json.errors ?? json).slice(0, 300)}`);
    return json.data;
  };
}

async function main() {
  const args = process.argv.slice(2);
  if (!args.length || (args[0] === "--entries" && args.length < 2)) {
    console.error("usage: flaky-to-linear.mjs <results.json> | --entries <flaky.json>...");
    process.exit(2);
  }
  const entries =
    args[0] === "--entries" ? readEntries(args.slice(1)) : collectFlaky(JSON.parse(readFileSync(args[0], "utf8")));
  console.log(`flaky entries: ${entries.length}${entries.length ? " — " + entries.map((e) => e.key).join(", ") : ""}`);
  if (!entries.length) return;
  const key = process.env.LINEAR_API_KEY;
  const team = process.env.LINEAR_TEAM_ID;
  const out = await run({
    entries,
    gql: key ? linearGql(key) : null,
    team,
    runUrl: process.env.RUN_URL,
    maxNew: Number(process.env.MAX_NEW || 5),
    dry: !key || !team,
  });
  console.log(JSON.stringify(out));
  if (out.failed.length) process.exit(1);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((err) => {
    // A card that could not be opened must be loud, not a pass.
    console.error(`::error::flaky-to-linear failed: ${err.message}`);
    process.exit(1);
  });
}
