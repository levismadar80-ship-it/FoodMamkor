/**
 * MEH-4467 — every window of the site is opened every night.
 *
 * Counts the places in the code that draw a window (a dialog, a sheet, a
 * question) file by file, and compares with e2e/window-list.ts. The count is by
 * place and not by file, so a second window added to a listed file is seen too.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { WINDOWS } from "../e2e/window-list";

const ROOT = path.resolve(__dirname, "..");
/** Source text without comments: a comment that names a window draws nothing. */
const codeOf = (text) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");
const count = (text, pattern) => (text.match(pattern) ?? []).length;

/** How many windows one file draws. `[role="dialog"]` is a selector that looks for one, and draws none. */
export function windowsIn(text) {
  const own = count(text, /(?<!\[)role="(?:alert)?dialog"/g);
  const asks = /["']@\/lib\/use-ask-first["']/.test(text) ? count(text, /(?<![\w.])ask\(/g) : 0;
  return count(text, /<(?:Dialog|dialog)\b/g) + (own || count(text, /\bsheetOnMobile\b/g)) + asks;
}

/** Every source file that can draw a window. The shell itself (ui/) and the question's hook are what windows are made of. */
function sourcesOnDisk() {
  const files = ["app", "components", "lib"].flatMap((dir) =>
    fs.readdirSync(path.join(ROOT, dir), { recursive: true }).map((f) => `${dir}/${String(f).split(path.sep).join("/")}`));
  return Object.fromEntries(
    files
      .filter((f) => /\.[jt]sx?$/.test(f) && !f.startsWith("components/ui/") && f !== "lib/use-ask-first.jsx" && !f.includes("/dev/"))
      .map((f) => [f, codeOf(fs.readFileSync(path.join(ROOT, f), "utf8"))]),
  );
}

/** What is wrong between the source and the list. Pure, so a control can break it. */
export function windowCoverage(sources, entries) {
  const listed = {};
  for (const { file, same } of entries) listed[file] = (listed[file] ?? 0) + (same ? 0 : 1);
  const drawn = Object.fromEntries(Object.keys(sources).map((f) => [f, windowsIn(sources[f])]).filter(([, n]) => n > 0));
  const files = [...new Set([...Object.keys(drawn), ...Object.keys(listed)])].sort();
  return files.filter((f) => (drawn[f] ?? 0) !== (listed[f] ?? 0)).map((f) => `${f}: ${drawn[f] ?? 0} in the code, ${listed[f] ?? 0} in the list`);
}

describe("control: each fault is seen", () => {
  const sources = {
    "components/A.jsx": "<Dialog onClose={x}>",
    "components/Ask.jsx": 'import useAskFirst from "@/lib/use-ask-first"; await ask({ a }); await ask({ b })',
    "components/Sheet.jsx": '<Popover sheetOnMobile><div role="dialog" /></Popover>',
    "lib/find.js": "document.querySelector('[role=\"dialog\"]'); ask(1)",
  };
  const entries = [
    { file: "components/A.jsx" },
    { file: "components/A.jsx", same: true },
    { file: "components/Ask.jsx" },
    { file: "components/Ask.jsx" },
    { file: "components/Sheet.jsx" },
  ];
  const check = (more = {}, list = entries) => windowCoverage({ ...sources, ...more }, list);

  it("agreeing lists are clean", () => expect(check()).toEqual([]));
  it("a window in a new file", () => expect(check({ "app/New.jsx": "<Dialog />" })).toEqual(["app/New.jsx: 1 in the code, 0 in the list"]));
  it("a second window added to a listed file", () =>
    expect(check({ "components/A.jsx": "<Dialog /><Dialog />" })).toEqual(["components/A.jsx: 2 in the code, 1 in the list"]));
  it("a question added to a listed file", () =>
    expect(check({ "components/Ask.jsx": `${sources["components/Ask.jsx"]}; ask({ c })` })).toEqual(["components/Ask.jsx: 3 in the code, 2 in the list"]));
  it("a listed window that was removed", () =>
    expect(check({ "components/A.jsx": "<p />" })).toEqual(["components/A.jsx: 0 in the code, 1 in the list"]));
});

describe("the real windows", () => {
  const sources = sourcesOnDisk();

  it("finds the windows (an empty walk would pass everything)", () => {
    expect(Object.values(sources).filter((text) => windowsIn(text) > 0).length).toBeGreaterThan(70);
  });

  it("is opened every night: e2e/window-list.ts", () => {
    expect(windowCoverage(sources, WINDOWS)).toEqual([]);
  });
});
