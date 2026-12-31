#!/usr/bin/env node
/**
 * MEH-4467 — a browser test that no device ran turns the run red.
 *
 * Counted on 31/12/2026: 12 tests had been skipped in every run whose log was
 * read (20–31/12), most of them since the day they were written (21/6), because
 * they waited for a password the job never had. Another five sat in a folder no
 * config loads. A skip is counted per device, so «300 skipped» is a normal line
 * and hid them. This asks per test: did any device run it? If not, its reason
 * has to be on the list, scripts/ci/e2e-may-not-run.tsv.
 *
 * Usage: node scripts/ci/e2e-never-ran.mjs <results.json of all devices> <local|staging>
 *   local    the run had its own seeded server (a PR, the merge queue)
 *   staging  the run read the staging server (nightly, a push to staging)
 * Prints markdown. Exit 1: a test did not run for a reason not on the list, or
 * a spec file sits where no run loads it.
 */
import { readFileSync, readdirSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const E2E = join(HERE, "..", "..", "frontend", "e2e");
const LIST = join(HERE, "e2e-may-not-run.tsv");
/** The folders the Playwright config loads (testMatch, and the golden project). */
const LOADED = ["flows/", "visual/", "golden/"];
/** `pytest` rows are read by pytest_never_ran.py. */
const WHERE = ["any", "local", "staging", "file", "pytest"];

/** Rows of the list: where, file, how the reason starts, why that is right. */
export function parseList(text) {
  return text.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("#")).map((line) => {
    const [where, file, reason, why] = line.split("\t").map((c) => c.trim());
    if (!WHERE.includes(where) || !file || !reason || !why) throw new Error(`e2e-may-not-run.tsv: a row needs four columns: ${line}`);
    return { where, file, reason, why };
  });
}

/**
 * Every test once, over all devices: how many there are, and those none of them
 * ran. A run that stops after its 15th failure leaves tests it never came to,
 * with no result at all (a skipped one has a result): those are only counted.
 */
export function neverRan(report) {
  const tests = new Map();
  const walk = (suite, path) => {
    for (const spec of suite.specs ?? []) {
      const file = basename(spec.file ?? suite.file ?? "");
      const title = [...path, spec.title].join(" › ");
      const entry = tests.get(`${file} ${title}`) ?? { file, title, ran: false, met: false, reasons: new Set() };
      for (const t of spec.tests ?? []) {
        if (t.results?.length) entry.met = true;
        if ((t.results ?? []).some((r) => r.status !== "skipped")) entry.ran = true;
        else entry.reasons.add((t.annotations ?? []).filter((a) => a.type === "skip" || a.type === "fixme").map((a) => a.description).find(Boolean) ?? "(no reason given)");
      }
      tests.set(`${file} ${title}`, entry);
    }
    for (const child of suite.suites ?? []) walk(child, child.title && child.title !== child.file ? [...path, child.title] : path);
  };
  for (const s of report.suites ?? []) walk(s, []);
  const all = [...tests.values()];
  const stopped = (report.stats?.unexpected ?? 0) > 0;
  const cut = (t) => stopped && !t.met;
  return { total: all.length, never: all.filter((t) => !t.ran && !cut(t)), cut: all.filter(cut).length };
}

/**
 * One listed reason is enough: the other devices then say «the phone only»,
 * which is true and no reason for the phone. A test with no listed reason is an offender.
 */
export function judge(never, list, where) {
  const rowFor = (t) => list.find((row) => (row.where === "any" || row.where === where) && (row.file === "*" || row.file === t.file) && [...t.reasons].some((r) => r.startsWith(row.reason)));
  const approved = [], offenders = [];
  for (const t of never) {
    const row = rowFor(t);
    if (row) approved.push({ ...t, why: row.why });
    else offenders.push(t);
  }
  return { approved, offenders };
}

/** Spec files outside the loaded folders that the list does not name. */
export function unloaded(files, list) {
  const named = new Set(list.filter((r) => r.where === "file").map((r) => r.file));
  return files.filter((f) => !LOADED.some((dir) => f.startsWith(dir)) && !named.has(f));
}

const cell = (text) => text.replaceAll("|", "\\|").replaceAll("`", "'");

export function toMarkdown({ total, approved, offenders, lost, cut = 0 }) {
  const byWhy = new Map();
  for (const t of approved) byWhy.set(t.why, (byWhy.get(t.why) ?? 0) + 1);
  return [
    `### ${total} browser tests: ${total - cut - approved.length - offenders.length} ran, ${approved.length} did not and may not, ${offenders.length + lost.length} did not and should have`,
    "",
    ...(cut ? [`The run stopped after its failures, before ${cut} more tests. Fix those failures first.`, ""] : []),
    ...(offenders.length ? ["| no device ran | the reason it gave |", "|---|---|", ...offenders.map((t) => `| ${cell(`${t.file} › ${t.title}`)} | ${cell([...t.reasons].join(" / "))} |`), ""] : []),
    ...(lost.length ? ["No config loads these files:", "", ...lost.map((f) => `- frontend/e2e/${f}`), ""] : []),
    ...(offenders.length + lost.length ? ["Make the test run. Only when it is right that it does not, add its reason to scripts/ci/e2e-may-not-run.tsv.", ""] : []),
    ...(byWhy.size ? ["| did not run | why that is right |", "|---|---|", ...[...byWhy].map(([why, n]) => `| ${n} | ${cell(why)} |`), ""] : []),
  ].join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file, where] = process.argv.slice(2);
  if (!file || !["local", "staging"].includes(where)) {
    console.error("usage: e2e-never-ran.mjs <results.json> <local|staging>");
    process.exit(2);
  }
  const list = parseList(readFileSync(LIST, "utf8"));
  const { total, never, cut } = neverRan(JSON.parse(readFileSync(file, "utf8")));
  if (!total) {
    console.error("e2e-never-ran: the report holds no test");
    process.exit(2);
  }
  const files = readdirSync(E2E, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith(".spec.ts")).map((e) => relative(E2E, join(e.parentPath, e.name)).replaceAll("\\", "/"));
  const result = { total, cut, ...judge(never, list, where), lost: unloaded(files, list) };
  process.stdout.write(toMarkdown(result));
  process.exitCode = result.offenders.length + result.lost.length ? 1 : 0;
}
