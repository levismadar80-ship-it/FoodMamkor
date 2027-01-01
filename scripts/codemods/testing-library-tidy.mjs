#!/usr/bin/env node
/**
 * Purpose: Fix the ESLint findings in unit tests that have one mechanical answer
 *          (MEH-4467), from the positions in an `eslint --format json` report.
 *
 *   npx eslint __tests__ --format json -o /tmp/r.json      (inside frontend/)
 *   node ../scripts/codemods/testing-library-tidy.mjs /tmp/r.json [--write]
 *
 * What it changes, and what it leaves for a person:
 *   prefer-screen-queries   x.getByText(…) and a destructured getByText(…) become
 *                           screen.getByText(…), only when render() itself returned it.
 *   prefer-find-by          await waitFor(() => screen.getByX(…)) becomes
 *                           await screen.findByX(…), also with a one-line expect.
 *   prefer-presence-queries only queryBy → getBy. The other direction is a false
 *                           alarm here: getByX(…).querySelector(…) is null checks a child.
 *   no-manual-cleanup       only `cleanup` that runs in afterEach. A cleanup in the
 *                           middle of a test is on purpose.
 *   unused-import           the plugin's own suggestion.
 * Dry by default. Run the changed files' tests after --write.
 */
import { readFileSync, writeFileSync } from "node:fs";

const [report, flag] = process.argv.slice(2);
if (!report) {
  console.error("usage: testing-library-tidy.mjs <eslint.json> [--write]");
  process.exit(2);
}
const escapePattern = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const QUERY = /^(?:get|query|find)(?:All)?By\w+$/;
const ARGS = String.raw`screen\.getBy(\w+)\(((?:[^()]|\([^()]*\))*)\)`;
const FIND = new RegExp(String.raw`await waitFor\(\s*\(\) =>\s*${ARGS},?\s*\)`, "g");
const FIND_EXPECT = new RegExp(String.raw`await waitFor\(\s*\(\) =>\s*expect\(${ARGS}\)\.toBeInTheDocument\(\),?\s*\)`, "g");

/**
 * render()'s own queries search the whole document, exactly like screen, so the
 * swap changes nothing. A helper may return within(…) instead, and there screen
 * would check more of the page than the test meant: only a plain render( counts,
 * or a helper in this file that is nothing but `=> render(…)`.
 */
function plainRender(source, call) {
  if (call === "render") return true;
  const escaped = escapePattern(call);
  return new RegExp(String.raw`(?:const ${escaped} = [^;{}]*=>|function ${escaped}\([^;]*?\) \{\s*return)\s*render\(`).test(source);
}

const callOf = (source, binding) => {
  const calls = [...source.matchAll(new RegExp(String.raw`(?:const|let) ${binding} = (?:await )?([\w$]+)\(`, "g"))].map((m) => m[1]);
  return calls.length > 0 && calls.every((call) => plainRender(source, call));
};

export function offsets(source) {
  const starts = [0];
  for (let i = 0; i < source.length; i += 1) if (source[i] === "\n") starts.push(i + 1);
  return (line, column) => starts[line - 1] + column - 1;
}

/** Drop a name from the import that brings it; an import left empty goes with it. */
export function dropImport(source, name) {
  return source.replace(/^import \{([^}]*)\} from ("[^"]+"|'[^']+');\n/gm, (whole, names, from) => {
    const kept = names.split(",").map((n) => n.trim()).filter((n) => n && n !== name);
    if (kept.length === names.split(",").filter((n) => n.trim()).length) return whole;
    if (!kept.length) return "";
    return names.includes("\n") ? `import {\n${kept.map((n) => `  ${n},`).join("\n")}\n} from ${from};\n` : `import { ${kept.join(", ")} } from ${from};\n`;
  });
}

export function addScreen(source) {
  if (/import \{[^}]*\bscreen\b[^}]*\} from ["']@testing-library\/react["']/.test(source)) return source;
  return source.replace(/import \{([^}]*?),?\s*\} from (["']@testing-library\/react["'])/, "import {$1, screen } from $2");
}

export function withoutCleanup(source) {
  const next = source
    .replace(/^afterEach\((?:cleanup|\(\) => cleanup\(\)|\(\) => \{\s*cleanup\(\);\s*\})\);\n/gm, "")
    .replace(/(afterEach\((?:async )?\(\) => \{\n)((?:(?!^\}\);)[\s\S])*?)^\s*cleanup\(\);\n/gm, "$1$2");
  const left = next.replace(/import \{[^}]*\} from [^\n]+/g, "").match(/\bcleanup\b(?!")/g);
  if (left) return source;
  const clean = dropImport(next, "cleanup");
  return /\bafterEach\(/.test(clean) ? clean : dropImport(clean, "afterEach");
}

export function edit(source, messages) {
  const at = offsets(source);
  const edits = [];
  let screen = false;
  let names = new Set();
  for (const m of messages) {
    if (m.ruleId === "sonarjs/unused-import" && m.suggestions?.[0]) {
      const { range, text } = m.suggestions[0].fix;
      edits.push([range[0], range[1], text]);
    }
    if (m.ruleId === "testing-library/prefer-presence-queries" && m.message.startsWith("Use `getBy*`") && m.fix) {
      edits.push([m.fix.range[0], m.fix.range[1], m.fix.text]);
    }
    if (m.ruleId === "testing-library/prefer-screen-queries") {
      const start = at(m.line, m.column);
      const name = source.slice(start).match(/^\w+/)?.[0] ?? "";
      if (!QUERY.test(name)) continue;
      const owner = source.slice(0, start).match(/([\w$]+)\.$/);
      if (owner) {
        if (!callOf(source, escapePattern(owner[1]))) continue;
        edits.push([start - owner[0].length, start, "screen."]);
      } else {
        const from = [...source.matchAll(/const \{([^}=]*)\} = ([\w$]+)\(/g)].filter((d) => d[1].split(",").some((n) => n.trim() === name));
        if (!from.length || !from.every((d) => plainRender(source, d[2]))) continue;
        edits.push([start, start, "screen."]);
        names.add(name);
      }
      screen = true;
    }
  }
  edits.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  let next = source;
  let last = Infinity;
  for (const [from, to, text] of edits) {
    if (to > last) continue;
    next = next.slice(0, from) + text + next.slice(to);
    last = from;
  }
  if (names.size) {
    next = next.replace(/^(\s*)const \{([^}=]*)\} = (render\w*\()/gm, (whole, pad, list, call) => {
      const kept = list.split(",").map((n) => n.trim()).filter((n) => n && !names.has(n));
      return kept.length ? `${pad}const { ${kept.join(", ")} } = ${call}` : `${pad}${call}`;
    });
  }
  if (messages.some((m) => m.ruleId === "testing-library/prefer-find-by")) {
    next = next
      .replace(FIND, (_, kind, args) => `await screen.findBy${kind}(${args})`)
      .replace(FIND_EXPECT, (_, kind, args) => `expect(await screen.findBy${kind}(${args})).toBeInTheDocument()`);
    if (!/\bwaitFor\(/.test(next)) next = dropImport(next, "waitFor");
  }
  if (messages.some((m) => m.ruleId === "testing-library/no-manual-cleanup")) next = withoutCleanup(next);
  return screen ? addScreen(next) : next;
}

let changed = 0;
for (const { filePath, messages } of JSON.parse(readFileSync(report, "utf8"))) {
  if (!/__tests__/.test(filePath) || !messages.length) continue;
  const source = readFileSync(filePath, "utf8");
  const next = edit(source, messages);
  if (next === source) continue;
  changed += 1;
  console.log(filePath);
  if (flag === "--write") writeFileSync(filePath, next);
}
console.error(`testing-library-tidy: ${changed} file(s) ${flag === "--write" ? "changed" : "would change"}`);
