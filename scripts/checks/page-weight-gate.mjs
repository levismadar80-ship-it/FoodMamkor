#!/usr/bin/env node
// Module:   page-weight-gate
// Purpose:  Stop a pull request that makes the home page or /producers heavier
//           than staging by more than a fixed allowance, before it merges.
//           Reads the Lighthouse CI report of the PR's own build (lhci upload
//           target "filesystem", ./lhci-report) and compares each page's
//           script bytes and total bytes with the baseline measured on a
//           staging build in the same CI setup.
// Why:      The absolute lines in lighthouserc.cjs are measured on
//           production. CI's local build has the seed's few businesses and no
//           Sentry, so it stays under them while production goes over: 1.5.47
//           and 1.5.48 failed the production budget, and the PR step (warn-
//           only, 20/12) passed on the same code. A comparison with a CI
//           baseline does not depend on the data, which is what size-limit
//           and the Next.js bundle-analysis action do (compare with base).
// Usage:    node scripts/checks/page-weight-gate.mjs <lhci-report-dir>
//             prints script / total bytes per page (always exit 0)
//           node scripts/checks/page-weight-gate.mjs <dir> --gate <baseline.json>
//             exit 1 when a page is over baseline + allowance
//           node scripts/checks/page-weight-gate.mjs <dir> --write <baseline.json>
//             writes the measured values as the new baseline
//           node --test scripts/checks/page-weight-gate.test.mjs  (self-test)
// Baseline: scripts/checks/page-weight-baseline.json. It only goes down. A PR
//           that must add weight (a new feature on the page) raises it in the
//           same PR, with the reason in the PR body; Sapir approves that
//           (rule 32: a constraint is not loosened silently).
// Does NOT: measure production (post-deploy-checks.yml does), judge timing
//           (too noisy on shared runners), or gate pages not in the baseline.
// History:  MEH-4088 (21/12/2026, after the 1.5.47 / 1.5.48 budget failures).
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { basename, join, resolve } from "node:path";

/** Allowance over the baseline before the gate fails, in bytes. */
export const ALLOWANCE = { script: 20 * 1024, total: 60 * 1024 };

/** Page path from a URL ("/he" and "/" are the same page). */
export function pagePath(url) {
  const p = new URL(url).pathname.replace(/\/$/, "") || "/";
  return p.replace(/^\/(he|en)(?=\/|$)/, "") || "/";
}

/**
 * Where a run's JSON is. lhci 0.17 writes `jsonPath` as join(outputDir, file)
 * (src/upload/upload.js), so with lighthouserc's "./lhci-report" it is
 * relative to the directory lhci ran in, not to the report folder: resolve it
 * from the working directory first, then fall back to the file name inside
 * the report folder (a report moved or downloaded elsewhere).
 */
export function reportFile(dir, jsonPath) {
  const fromCwd = resolve(jsonPath);
  return existsSync(fromCwd) ? fromCwd : join(dir, basename(jsonPath));
}

/** { path: { script, total } } from an lhci filesystem report directory. */
export function measure(dir) {
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  const out = {};
  for (const run of manifest.filter((r) => r.isRepresentativeRun)) {
    const lhr = JSON.parse(readFileSync(reportFile(dir, run.jsonPath), "utf8"));
    const items = lhr.audits?.["resource-summary"]?.details?.items || [];
    const script = items.find((i) => i.resourceType === "script")?.transferSize;
    const total = lhr.audits?.["total-byte-weight"]?.numericValue;
    if (typeof script !== "number" || typeof total !== "number") {
      throw new Error(`no byte numbers for ${run.url}: the report is not a Lighthouse JSON`);
    }
    out[pagePath(run.url)] = { script, total: Math.round(total) };
  }
  if (Object.keys(out).length === 0) throw new Error(`no representative runs in ${dir}/manifest.json`);
  return out;
}

/** Lines over baseline + allowance; pages missing from either side are reported, not passed. */
export function compare(measured, baseline, allowance = ALLOWANCE) {
  const over = [];
  const missing = [];
  for (const [path, base] of Object.entries(baseline.pages || {})) {
    const now = measured[path];
    if (!now) { missing.push(path); continue; }
    for (const key of ["script", "total"]) {
      if (now[key] > base[key] + allowance[key]) over.push({ path, key, now: now[key], base: base[key] });
    }
  }
  return { over, missing };
}

const kib = (n) => `${(n / 1024).toFixed(0)} KiB`;

function main(argv) {
  const [dir, flag, file] = argv;
  if (!dir || !existsSync(join(dir, "manifest.json"))) {
    console.error(`page-weight-gate: no lhci report at ${dir || "(none)"}/manifest.json`);
    return 2;
  }
  const measured = measure(dir);
  for (const [path, v] of Object.entries(measured)) console.log(`page-weight: ${path} script ${kib(v.script)} · total ${kib(v.total)}`);
  if (flag === "--write") {
    writeFileSync(file, JSON.stringify({ measured_on: new Date().toISOString().slice(0, 10), pages: measured }, null, 2) + "\n");
    console.log(`page-weight-gate: wrote ${file}`);
    return 0;
  }
  if (flag !== "--gate") return 0;
  const baseline = JSON.parse(readFileSync(file, "utf8"));
  if (Object.keys(baseline.pages || {}).length === 0) {
    // Only until the first CI measurement fills it (MEH-4088): loud, so it is
    // never read as a pass, and a failure once `fill_by` has passed, so an
    // empty baseline cannot become the permanent state.
    const late = baseline.fill_by && new Date().toISOString().slice(0, 10) > baseline.fill_by;
    console.log(`::${late ? "error" : "warning"} title=page-weight-gate NOT GATED::${file} has no pages, so this run checked nothing. Fill it with --write from a staging-based CI run${baseline.fill_by ? ` (due ${baseline.fill_by})` : ""}.`);
    return late ? 1 : 0;
  }
  const { over, missing } = compare(measured, baseline);
  for (const p of Object.keys(measured).filter((k) => !(k in baseline.pages))) {
    console.log(`page-weight-gate: ${p} was measured but has no baseline line, so it is not gated`);
  }
  for (const p of missing) console.log(`::error title=page-weight-gate::${p} is in the baseline but was not measured in this run`);
  for (const o of over) {
    console.log(`::error title=Page weight over staging::${o.path} ${o.key} ${kib(o.now)}, staging ${kib(o.base)} (+${kib(o.now - o.base)}, allowance ${kib(ALLOWANCE[o.key])}). Cut the weight, or raise the baseline with a reason in the PR body.`);
  }
  if (over.length || missing.length) return 1;
  console.log(`page-weight-gate: every page within staging + allowance (${Object.keys(baseline.pages).length} pages)`);
  return 0;
}

if (import.meta.url === `file://${process.argv[1]}`) process.exit(main(process.argv.slice(2)));
