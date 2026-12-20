#!/usr/bin/env node
// tsc ratchet for the e2e TypeScript project (MEH-581, Sapir 20/12).
//
// Why: `tsc --project tsconfig.e2e.json` reports ~96 pre-existing errors
// across ~40 e2e files, so the CI job ran with `|| true` and caught nothing.
// This freezes today's errors per (file, error code) in
// tsc-ratchet-baseline.tsv. A count that RISES, or a new (file, code) pair,
// fails; a count that falls is reported so the baseline can be lowered.
// Line numbers are not part of the key, so moving code does not fail.
//
//   node scripts/tsc-ratchet.mjs              compare (CI)
//   node scripts/tsc-ratchet.mjs --update     rewrite the baseline (only to lower it)
//   node scripts/tsc-ratchet.mjs --self-test  prove the comparator discriminates
//
// Run from frontend/.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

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
    `# file\tcode\tcount — frozen tsc errors (tsconfig.e2e.json); regenerate with --update, only to lower\n${rows.join("\n")}\n`,
  );
}

function runTsc() {
  try {
    return execFileSync("npx", ["tsc", "--project", "tsconfig.e2e.json", "--noEmit", "--pretty", "false"], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (e) {
    // tsc exits 2 when it found errors; anything without parsable output is a real failure.
    const out = `${e.stdout || ""}`;
    if (!LINE.test(out.split("\n").find((l) => LINE.test(l)) || "")) {
      process.stderr.write(out + (e.stderr || ""));
      throw new Error("tsc failed without reporting type errors");
    }
    return out;
  }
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
      process.exit(1);
    }
  }
}
