/**
 * Module:   ts-check-files.mjs
 * Purpose:  Type-check every app/components/lib file that opts in with
 *           `// @ts-check` (new files must: scripts/checks/typed-new-modules.sh).
 *           Gives an AI agent (and a person) a red on a wrong prop or a wrong
 *           argument instead of a runtime bug. No TypeScript conversion.
 * Does NOT: check files without the marker, or tests.
 * Control:  __tests__/fixtures/ts-check/known-error.js must produce an error,
 *           and three real files must be found, so a checker that silently
 *           checks nothing goes red.
 * Runs:     in CI's «Frontend tsc strict (ratchet)» job, called by
 *           scripts/tsc-ratchet.mjs. By hand, from frontend/ after `npm ci`:
 *           node scripts/ts-check-files.mjs
 * History:  13/11/2026 — created as a vitest test (AI-friendliness review).
 *           25/12/2026 — moved out of vitest: vitest splits its shards by file
 *           count, not by time, and this one file took 243 s of a 15-minute
 *           shard, which was then cut (MEH-4467). A whole-tree type check is
 *           not a unit test and has its own job.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIRS = ["app", "components", "lib"];
const SKIP = /(^|\/)(__tests__|e2e|node_modules|generated)\//;
const CONTROL = path.join(ROOT, "__tests__/fixtures/ts-check/known-error.js");
// Real files that opted in on 13/11: if the marker scan breaks, they go missing.
const ANCHORS = ["lib/dates.js", "lib/css-url.js", "lib/label-in-name.js"];

function rel(file) {
  return path.relative(ROOT, file).split(path.sep).join("/");
}

function walk(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else if (/\.(js|jsx)$/.test(entry.name) && !SKIP.test(rel(p))) out.push(p);
  }
  return out;
}

function optedIn() {
  return DIRS.flatMap((d) => walk(path.join(ROOT, d), [])).filter((f) =>
    fs.readFileSync(f, "utf8").split("\n", 5).some((l) => l.trim() === "// @ts-check"),
  );
}

function diagnose(files) {
  const cfg = ts.readConfigFile(path.join(ROOT, "tsconfig.json"), ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, ROOT);
  const program = ts.createProgram(files, {
    ...parsed.options,
    noEmit: true,
    allowJs: true,
    // Gentle mode for JS: catch wrong props, wrong arguments, typos and missing
    // imports, without demanding a JSDoc type on every parameter.
    noImplicitAny: false,
    strictNullChecks: false,
    useUnknownInCatchVariables: false,
  });
  const wanted = new Set(files.map((f) => path.resolve(f)));
  return ts
    .getPreEmitDiagnostics(program)
    .filter((d) => d.file && wanted.has(path.resolve(d.file.fileName)))
    .map((d) => {
      const { line } = d.file.getLineAndCharacterOfPosition(d.start ?? 0);
      return `${rel(d.file.fileName)}:${line + 1}: ${ts.flattenDiagnosticMessageText(d.messageText, "\n")}`;
    });
}

/** Runs the check, prints the verdict, returns true when it passed. */
export function checkTsCheckFiles() {
  if (diagnose([CONTROL]).length === 0) {
    console.log("::error::ts-check control failed: the known-error fixture was not reported, so nothing is being checked");
    return false;
  }
  const files = optedIn();
  const found = new Set(files.map(rel));
  const missing = ANCHORS.filter((a) => !found.has(a));
  if (missing.length) {
    console.log(`::error::ts-check control failed: the marker scan missed ${missing.join(", ")}`);
    return false;
  }
  const errors = diagnose(files);
  for (const e of errors) console.log(`::error::${e}`);
  console.log(`// @ts-check: ${files.length} files, ${errors.length} type errors`);
  return errors.length === 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(checkTsCheckFiles() ? 0 : 1);
}
