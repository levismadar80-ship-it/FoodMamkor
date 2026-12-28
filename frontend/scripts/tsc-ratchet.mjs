#!/usr/bin/env node
// tsc ratchet for the e2e TypeScript project (MEH-581, Sapir 20/12).
//
// All E2E TypeScript must pass strict checking. Infer the types of imported JS
// from its source. The JS files themselves have a separate check below.
//   node scripts/tsc-ratchet.mjs              compare (CI)
//   node scripts/tsc-ratchet.mjs --update     rewrite the baseline (refuses to raise it
//                                             unless --allow-raise is also given)
//   node scripts/tsc-ratchet.mjs --self-test  prove the comparator discriminates
//
// The compare run also type-checks the `// @ts-check` files (ts-check-files.mjs,
// MEH-4467): same job, same compiler, and no unit-test shard carries it.
//
// Run from frontend/ after npm ci generates lib/generated/api.zod.js.
import ts from "typescript";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { checkTsCheckFiles } from "./ts-check-files.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const BASELINE = path.join(here, "tsc-ratchet-baseline.tsv");
const LINE = /^(.+?)\(\d+,\d+\): error (TS\d+):/;

export function parse(output) {
  const counts = new Map();
  for (const raw of output.split("\n")) {
    const m = LINE.exec(raw.trim());
    if (!m) continue;
    const key = `${m[1].replace(/\\/g, "/")}\t${m[2]}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}

export function compare(baseline, current) {
  const rose = [];
  const fell = [];
  for (const [key, n] of current) {
    const b = baseline.get(key) || 0;
    if (n > b) rose.push(`${key.replaceAll("\t", " ")}: ${b} -> ${n}`);
  }
  for (const [key, b] of baseline) {
    const n = current.get(key) || 0;
    if (n < b) fell.push(`${key.replaceAll("\t", " ")}: ${b} -> ${n}`);
  }
  return { rose, fell };
}

function readBaseline() {
  const m = new Map();
  if (!existsSync(BASELINE)) return m;
  for (const line of readFileSync(BASELINE, "utf8").split("\n")) {
    if (!line || line.startsWith("#")) continue;
    const [file, code, n] = line.split("\t");
    m.set(`${file}\t${code}`, Number(n));
  }
  return m;
}

function writeBaseline(counts) {
  const rows = [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([k, n]) => `${k}\t${n}`);
  writeFileSync(
    BASELINE,
    `# file\tcode\tcount — frozen tsc errors (tsconfig.e2e.json); regenerate with --update, only to lower\n${rows.map((row) => row + "\n").join("")}`,
  );
}

// A tsc run is trusted only when its exit status and its output agree:
// 0 with no error lines, or 2 with at least one error line and EVERY error
// line in `file(l,c): error TSxxxx` form. A crash, a kill, a config error
// (`error TS5058` with no file) or an empty run is a failure, never "fewer
// errors" — a null output must not read as the reassuring one.
export function checkRun(status, output) {
  const errLines = output.split("\n").map((l) => l.trim()).filter((l) => /(^|: )error TS\d+/.test(l));
  const unparsed = errLines.filter((l) => !LINE.test(l));
  if (unparsed.length) return `tsc printed errors the ratchet cannot key: ${unparsed[0]}`;
  if (status === 0) return errLines.length ? "tsc exited 0 but printed errors" : null;
  if (status === 2) return errLines.length ? null : "tsc exited 2 without reporting type errors";
  return `tsc exited ${status}`;
}

function runTsc() {
  const host = { ...ts.sys, getCanonicalFileName: ts.createGetCanonicalFileName(ts.sys.useCaseSensitiveFileNames), getNewLine: () => ts.sys.newLine };
  const config = ts.readConfigFile("tsconfig.e2e.json", ts.sys.readFile);
  if (config.error) throw new Error(ts.formatDiagnostic(config.error, host));
  const { fileNames, options, errors } = ts.parseJsonConfigFileContent(config.config, ts.sys, process.cwd());
  if (errors.length) throw new Error(ts.formatDiagnostics(errors, host));
  if (!options.strict || !fileNames.some((f) => f.endsWith(".spec.ts"))) {
    throw new Error("Expected strict TypeScript and E2E specs");
  }
  const program = ts.createProgram(fileNames, options);
  const diagnostics = ts.getPreEmitDiagnostics(program).filter(
    (d) => !d.file || !/\.jsx?$/.test(d.file.fileName),
  );
  const out = ts.formatDiagnostics(diagnostics, host);
  const problem = checkRun(diagnostics.length ? 2 : 0, out);
  if (problem) throw new Error(problem);
  if (diagnostics.length) process.stderr.write(out);
  return out;
}

function selfTest() {
  const base = parse("e2e/a.spec.ts(1,1): error TS7006: x\ne2e/a.spec.ts(9,2): error TS7006: y\n");
  const same = parse("e2e/a.spec.ts(5,1): error TS7006: x\ne2e/a.spec.ts(7,2): error TS7006: y\n");
  const more = parse("e2e/a.spec.ts(5,1): error TS7006: x\ne2e/a.spec.ts(7,2): error TS7006: y\ne2e/a.spec.ts(8,2): error TS7006: z\n");
  const newCode = parse("e2e/a.spec.ts(5,1): error TS7006: x\ne2e/a.spec.ts(7,2): error TS2345: y\n");
  const fewer = parse("e2e/a.spec.ts(5,1): error TS7006: x\n");
  const cases = [
    ["same count, moved lines", compare(base, same).rose.length === 0],
    ["one more error fails", compare(base, more).rose.length === 1],
    ["new error code fails", compare(base, newCode).rose.length === 1],
    ["fewer errors pass and are reported", compare(base, fewer).rose.length === 0 && compare(base, fewer).fell.length === 1],
    ["non-error lines ignored", parse("Found 2 errors.\n  e2e/x.ts:3 note").size === 0],
    ["exit 2 with keyed errors is trusted", checkRun(2, "e2e/a.ts(1,1): error TS7006: x\n") === null],
    ["clean exit 0 is trusted", checkRun(0, "") === null],
    ["exit 2 with no output fails", checkRun(2, "") !== null],
    ["killed tsc (exit 137) fails", checkRun(137, "e2e/a.ts(1,1): error TS7006: x\n") !== null],
    ["config error without a file fails", checkRun(2, "error TS5058: The specified path does not exist\n") !== null],
    ["exit 0 that printed errors fails", checkRun(0, "e2e/a.ts(1,1): error TS7006: x\n") !== null],
  ];
  let bad = 0;
  for (const [name, ok] of cases) {
    console.log(`${ok ? "ok  " : "FAIL"} ${name}`);
    if (!ok) bad++;
  }
  process.exit(bad ? 1 : 0);
}

if (process.argv.includes("--self-test")) selfTest();
else {
  const current = parse(runTsc());
  if (process.argv.includes("--update")) {
    const { rose } = compare(readBaseline(), current);
    if (rose.length && !process.argv.includes("--allow-raise")) {
      for (const r of rose) console.log(`would raise: ${r}`);
      console.log("--update only lowers the baseline. A rename or move needs --allow-raise, and the PR says why.");
      process.exit(1);
    }
    writeBaseline(current);
    console.log(`baseline written: ${[...current.values()].reduce((a, b) => a + b, 0)} errors`);
  } else {
    const baseline = readBaseline();
    const { rose, fell } = compare(baseline, current);
    const total = (m) => [...m.values()].reduce((a, b) => a + b, 0);
    console.log(`tsc e2e errors: ${total(current)} now, ${total(baseline)} in baseline`);
    for (const f of fell) console.log(`fixed (lower the baseline with --update): ${f}`);
    if (rose.length) {
      for (const r of rose) console.log(`::error::new tsc error ${r}`);
      console.log("Fix the new errors, or type them; the baseline only goes down.");
    }
    // Both checks always run, so one red does not hide the other.
    const typed = checkTsCheckFiles();
    if (current.size || !typed) process.exit(1);
  }
}
