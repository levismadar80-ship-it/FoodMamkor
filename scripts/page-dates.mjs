#!/usr/bin/env node
/**
 * Module:   page-dates
 * Purpose:  The «עודכן» / «עדכון אחרון» date on a page comes from the page's
 *           own text, not from a hand-written month (Sapir 08/12/2026,
 *           MEH-4459: «כל תאריך עדכון»). For each page below it hashes that
 *           page's messages (he + en, minus the date line itself) and keeps
 *           { hash, date } in frontend/lib/page-dates.json. `--check` fails when
 *           the text changed and the date did not; `--write` stamps today's
 *           Israel date on every page whose text changed.
 * Touches:  reads frontend/messages/{he,en}.json; `--write` rewrites
 *           frontend/lib/page-dates.json.
 * Does NOT: decide whether a change is big enough to mention (any change to
 *           the page's text moves the date, as the legal pages need).
 * Related:  frontend/lib/page-dates.js (reads the file and formats the date),
 *           scripts/checks/page-dates-guard.sh (runs --check in Repo guards).
 *
 * Usage: node scripts/page-dates.mjs --check | --write
 */
import { createHash } from "node:crypto";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "frontend/lib/page-dates.json");

// page → the messages namespace that holds its text, and the keys that hold
// the date line itself (left out of the hash, or stamping it would move it).
export const PAGES = {
  about: { ns: "about", dateKeys: ["updated_at"] },
  privacy: { ns: "privacy", dateKeys: ["date_label"] },
  terms: { ns: "terms", dateKeys: ["date_label"] },
  terms_business: { ns: "terms_business", dateKeys: ["date_label"] }, // MEH-4815
  accessibility: { ns: "accessibility", dateKeys: ["statement_date"] },
};

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((k) => [k, stable(value[k])]));
  }
  return value;
}

export function pageHash(messagesByLocale, { ns, dateKeys }) {
  const h = createHash("sha256");
  for (const locale of Object.keys(messagesByLocale).sort()) {
    const sub = { ...(messagesByLocale[locale][ns] ?? {}) };
    for (const k of dateKeys) delete sub[k];
    // Search-result text (meta_title, meta_description) is not page text: a
    // new meta description must not move the «עודכן» date the reader sees.
    for (const k of Object.keys(sub)) if (k.startsWith("meta_")) delete sub[k];
    h.update(`${locale}\n${JSON.stringify(stable(sub))}\n`);
  }
  return h.digest("hex").slice(0, 16);
}

function israelToday() {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date()); // guard-ok: a build script, not the client clock
}

function main(mode) {
  const messages = {
    he: JSON.parse(readFileSync(join(ROOT, "frontend/messages/he.json"), "utf8")),
    en: JSON.parse(readFileSync(join(ROOT, "frontend/messages/en.json"), "utf8")),
  };
  let stored = {};
  try {
    stored = JSON.parse(readFileSync(OUT, "utf8"));
  } catch {
    stored = {};
  }
  const stale = [];
  const next = {};
  for (const [page, spec] of Object.entries(PAGES)) {
    const hash = pageHash(messages, spec);
    const prev = stored[page];
    if (prev && prev.hash === hash) {
      next[page] = prev;
    } else {
      stale.push(page);
      next[page] = { hash, date: israelToday() };
    }
  }
  if (mode === "--write") {
    writeFileSync(OUT, `${JSON.stringify(next, null, 2)}\n`);
    console.log(stale.length ? `page-dates: stamped ${stale.join(", ")}` : "page-dates: nothing changed");
    return 0;
  }
  if (stale.length) {
    console.error(
      `page-dates: the text of ${stale.join(", ")} changed but its «עודכן» date did not.\n` +
        "  Run: node scripts/page-dates.mjs --write   (stamps today's Israel date)",
    );
    return 1;
  }
  console.log(`page-dates: ${Object.keys(PAGES).length} pages, dates match their text`);
  return 0;
}

// Compare real paths as file URLs, so a Windows path, a space or a symlink
// still counts as "run directly" (rule-5a reviewer: a silent no-op otherwise).
const invokedDirectly =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
if (invokedDirectly) {
  const mode = process.argv[2];
  if (mode !== "--check" && mode !== "--write") {
    console.error("usage: node scripts/page-dates.mjs --check | --write");
    process.exit(2);
  }
  process.exit(main(mode));
}
