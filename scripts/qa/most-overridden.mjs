/**
 * Module:   most-overridden
 * Purpose:  Which shared part do the screens dress up themselves most often,
 *           and with what. A part many screens change is missing an option, so
 *           the part is fixed and not the screens (Figma's detach count, Sapir
 *           27/12/2026, MEH-4467). Part of the monthly issue.
 * Does NOT: count by itself: the findings are those of the two rules in
 *           frontend/eslint-rules/shared-look.mjs. Blocks nothing.
 * Related:  .github/workflows/recurring-checks.yml (monthly), eslint-ratchet.mjs.
 * Usage:    node scripts/qa/most-overridden.mjs   (needs frontend/node_modules)
 */
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { noHandDrawnButton, noLookOnShared } from "../../frontend/eslint-rules/shared-look.mjs";

const FRONTEND = resolve(dirname(fileURLToPath(import.meta.url)), "../../frontend");
const TOP_LOOKS = 3;

/** Only the two rules, so a whole run takes seconds. */
export const CONFIG = [
  { ignores: ["components/ui/**"] },
  {
    files: ["**/*.{js,jsx}"],
    linterOptions: { reportUnusedDisableDirectives: "off" },
    languageOptions: { ecmaVersion: "latest", sourceType: "module", parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: { look: { rules: { shared: noLookOnShared, drawn: noHandDrawnButton } } },
    rules: { "look/shared": "warn", "look/drawn": "warn" },
  },
];

/** @param {{ filePath: string, messages: { ruleId: string | null, message: string }[] }[]} results */
export function tally(results) {
  const parts = new Map();
  let drawn = 0;
  for (const { filePath, messages } of results) {
    for (const { ruleId, message } of messages) {
      if (ruleId === "look/drawn") drawn += 1;
      if (ruleId !== "look/shared") continue;
      const [, looks, tag] = message.match(/^`([^`]*)` changes how <(\w+)>/);
      const row = parts.get(tag) ?? parts.set(tag, { tag, places: 0, files: new Set(), looks: new Map() }).get(tag);
      row.places += 1;
      row.files.add(filePath);
      for (const look of looks.split(" ")) row.looks.set(look, (row.looks.get(look) ?? 0) + 1);
    }
  }
  return { drawn, parts: [...parts.values()].sort((a, b) => b.places - a.places || a.tag.localeCompare(b.tag)) };
}

/** @param {ReturnType<typeof tally>} counts */
export function render({ parts, drawn }) {
  const top = (looks) => [...looks].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, TOP_LOOKS).map(([look, n]) => `\`${look}\` (${n})`).join(", ");
  return [
    "רכיב שהרבה מסכים משנים את המראה שלו: כנראה חסרה בו אפשרות. מתקנים את הרכיב ולא את המסכים.",
    "",
    "| רכיב | מקומות | קבצים | מה משנים הכי הרבה |",
    "|---|---|---|---|",
    ...parts.map((p) => `| \`${p.tag}\` | ${p.places} | ${p.files.size} | ${top(p.looks)} |`),
    "",
    `כפתורים שצוירו ביד במסך: ${drawn}.`,
  ].join("\n");
}

async function main() {
  const { ESLint } = createRequire(join(FRONTEND, "package.json"))("eslint");
  const eslint = new ESLint({ cwd: FRONTEND, overrideConfigFile: true, overrideConfig: CONFIG });
  const results = await eslint.lintFiles(["app", "components"]);
  const broken = results.filter((r) => r.messages.some((m) => m.fatal));
  if (!results.length || broken.length) throw new Error(`most-overridden: ${results.length} files read, could not parse ${broken.map((r) => r.filePath).join(", ") || "none"}`);
  console.log(render(tally(results)));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
