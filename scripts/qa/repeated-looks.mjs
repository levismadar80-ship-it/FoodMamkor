/**
 * Module:   repeated-looks
 * Purpose:  Which look do several screens write by hand, word for word: the
 *           same element with the same look classes in four files or more. Such
 *           a look is a shared part nobody made yet (Sapir 28/12/2026: «איך
 *           אתה יודע שיש מספיק רכיבים משותפים», MEH-4467). Monthly issue.
 * Does NOT: decide. A person reads the rows: a part that exists and was not
 *           used, a part to add, or two things that only happen to look alike.
 *           Sees className="…" and className={`…`}; a look built in a variable
 *           is not counted. Blocks nothing.
 * Related:  .github/workflows/recurring-checks.yml (monthly), most-overridden.mjs
 *           (parts that exist and the screens change).
 * Usage:    node scripts/qa/repeated-looks.mjs
 */
import { readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const FRONTEND = resolve(dirname(fileURLToPath(import.meta.url)), "../../frontend");
const SHARED = "components/ui/";
/** Fewer classes than this is a colour or a gap, not a look. */
const MIN_CLASSES = 3;
const MIN_FILES = 4;
const TOP_ROWS = 15;
const TOP_NAMES = 3;

const LOOK = /^(bg-|border|rounded|shadow|text-(?!start$|end$|center$|balance$|pretty$)|font-|ring|divide|p[xytbse]?-)/;
const TAG = /<([A-Za-z][\w.]*)\b[^<>]*?className=(?:"([^"]+)"|\{`([^`]+)`\})/g;

/** @param {Record<string, string>} sources file name to its text
 *  @returns {{ tag: string, look: string, files: string[] }[]} */
export function repeatedLooks(sources, minFiles = MIN_FILES) {
  const seen = new Map();
  for (const [file, text] of Object.entries(sources)) {
    for (const [, tag, plain, template] of text.matchAll(TAG)) {
      const look = [...new Set((plain ?? template).split(/\s+/).filter((c) => LOOK.test(c)))].sort();
      if (look.length < MIN_CLASSES) continue;
      const key = `${tag} ${look.join(" ")}`;
      const row = seen.get(key) ?? seen.set(key, { tag, look: look.join(" "), files: new Set() }).get(key);
      row.files.add(file);
    }
  }
  return [...seen.values()]
    .map((row) => ({ ...row, files: [...row.files].sort() }))
    .filter((row) => row.files.length >= minFiles)
    .sort((a, b) => b.files.length - a.files.length || a.look.localeCompare(b.look));
}

/** A route file is always page.js: its folder says which one. @param {string} file */
const nameOf = (file) => (/^(page|layout)\.jsx?$/.test(basename(file)) ? `${basename(dirname(file))}/${basename(file)}` : basename(file));

/** @param {ReturnType<typeof repeatedLooks>} rows @param {number} read how many files were read */
export function render(rows, read) {
  return [
    `מראה שכמה מסכים כותבים ביד, מילה במילה: ${rows.length} כאלה, מתוך ${read} קבצים שנקראו. לכל שורה: יש כבר רכיב כזה ולא השתמשו בו, או שחסר רכיב.`,
    "",
    "| אלמנט | מראה | קבצים | למשל |",
    "|---|---|---|---|",
    ...rows.slice(0, TOP_ROWS).map((r) => `| \`${r.tag}\` | \`${r.look}\` | ${r.files.length} | ${r.files.slice(0, TOP_NAMES).map(nameOf).join(", ")} |`),
  ].join("\n");
}

/** Every screen file outside the shared parts. */
export function screenSources() {
  const sources = {};
  for (const root of ["app", "components"]) {
    for (const entry of readdirSync(join(FRONTEND, root), { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !/\.jsx?$/.test(entry.name)) continue;
      const path = join(entry.parentPath, entry.name);
      const name = relative(FRONTEND, path).replaceAll("\\", "/");
      if (!name.startsWith(SHARED)) sources[name] = readFileSync(path, "utf8");
    }
  }
  return sources;
}

function main() {
  const sources = screenSources();
  const read = Object.keys(sources).length;
  if (!read) throw new Error("repeated-looks: no files read");
  console.log(render(repeatedLooks(sources), read));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
