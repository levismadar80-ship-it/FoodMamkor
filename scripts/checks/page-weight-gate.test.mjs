// Self-test for scripts/checks/page-weight-gate.mjs (MEH-4088). Run:
//   node --test scripts/checks/page-weight-gate.test.mjs
// The fixture is an lhci filesystem report with the fields Lighthouse 12
// writes (resource-summary items, total-byte-weight numericValue). Each check
// was shown failing against a broken gate before it was kept (MEH-1619).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { measure, compare, pagePath, reportFile, ALLOWANCE } from "./page-weight-gate.mjs";

function report(pages) {
  const dir = mkdtempSync(join(tmpdir(), "pwg-"));
  const manifest = pages.map(([url, script, total], i) => {
    const jsonPath = join(dir, `r${i}.json`);
    writeFileSync(jsonPath, JSON.stringify({
      audits: {
        "resource-summary": { details: { items: [{ resourceType: "total", transferSize: total }, { resourceType: "script", transferSize: script }] } },
        "total-byte-weight": { numericValue: total },
      },
    }));
    return { url, isRepresentativeRun: true, jsonPath };
  });
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest));
  return dir;
}

const BASE = { pages: { "/": { script: 500_000, total: 1_200_000 }, "/producers": { script: 450_000, total: 1_100_000 } } };

test("the same locale-less page for /he and /", () => {
  assert.equal(pagePath("http://localhost:3000/he"), "/");
  assert.equal(pagePath("http://localhost:3000/"), "/");
  assert.equal(pagePath("http://localhost:3000/he/producers/"), "/producers");
});

test("a build at the baseline passes", () => {
  const m = measure(report([["http://localhost:3000/", 500_000, 1_200_000], ["http://localhost:3000/producers", 450_000, 1_100_000]]));
  assert.deepEqual(compare(m, BASE), { over: [], missing: [] });
});

test("script growth past the allowance fails, inside it passes", () => {
  const grown = measure(report([["http://localhost:3000/", 500_000 + ALLOWANCE.script + 1, 1_200_000], ["http://localhost:3000/producers", 450_000 + ALLOWANCE.script, 1_100_000]]));
  const { over } = compare(grown, BASE);
  assert.deepEqual(over.map((o) => `${o.path}:${o.key}`), ["/:script"]);
});

test("total growth (images) past the allowance fails", () => {
  const grown = measure(report([["http://localhost:3000/", 500_000, 1_200_000 + ALLOWANCE.total + 1], ["http://localhost:3000/producers", 450_000, 1_100_000]]));
  assert.deepEqual(compare(grown, BASE).over.map((o) => `${o.path}:${o.key}`), ["/:total"]);
});

test("a baseline page that was not measured is reported, never passed", () => {
  const m = measure(report([["http://localhost:3000/", 500_000, 1_200_000]]));
  assert.deepEqual(compare(m, BASE).missing, ["/producers"]);
});

test("a report with no byte numbers throws instead of reading as zero", () => {
  const dir = mkdtempSync(join(tmpdir(), "pwg-"));
  writeFileSync(join(dir, "r.json"), JSON.stringify({ audits: {} }));
  writeFileSync(join(dir, "manifest.json"), JSON.stringify([{ url: "http://x/", isRepresentativeRun: true, jsonPath: join(dir, "r.json") }]));
  assert.throws(() => measure(dir), /no byte numbers/);
});

test("a cwd-relative jsonPath (how lhci 0.17 writes ./lhci-report) is found", () => {
  // The shape of a real CI manifest: jsonPath = "lhci-report/<file>.json",
  // relative to the directory lhci ran in (upload.js joins outputDir and file).
  const root = mkdtempSync(join(tmpdir(), "pwg-"));
  const dir = join(root, "lhci-report");
  mkdirSync(dir);
  writeFileSync(join(dir, "a.report.json"), JSON.stringify({
    audits: { "resource-summary": { details: { items: [{ resourceType: "script", transferSize: 1 }] } }, "total-byte-weight": { numericValue: 2 } },
  }));
  writeFileSync(join(dir, "manifest.json"), JSON.stringify([{ url: "http://localhost:3000/he", isRepresentativeRun: true, jsonPath: "lhci-report/a.report.json" }]));
  const cwd = process.cwd();
  try {
    process.chdir(root);
    assert.deepEqual(measure("lhci-report"), { "/": { script: 1, total: 2 } });
    process.chdir(tmpdir());
    assert.equal(reportFile(dir, "lhci-report/a.report.json"), join(dir, "a.report.json"));
  } finally {
    process.chdir(cwd);
  }
});
