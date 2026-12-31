/**
 * Module:   PrintedPages.test
 * Purpose:  A page that prints itself (its own @page, or a print button) is on
 *           the list e2e/flows/102-printed-pages.spec.ts opens and measures, so
 *           a new one can't go out without anyone looking at its paper.
 * Does NOT: open anything; the spec does.
 * History:  MEH-4467 (creation)
 */
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "..");
const SPEC = readFileSync(path.join(ROOT, "e2e/flows/102-printed-pages.spec.ts"), "utf8");
/** Whole addresses only: «/producer/dashboard» is not opened because a page under it is. */
const OPENED = new Set([...SPEC.matchAll(/["`](\/[a-z/-]+)[?"`]/g)].map((m) => m[1]));
/** The shared button is no page; each page that shows it is one. */
const BUTTON = "components/producer/PrintButton.jsx";
const PRINTS = /@page\b|window\.print\(|<PrintButton\b/;

/** app/[locale]/x/y/File.jsx → /x/y */
const addressOf = (file) => `/${path.posix.dirname(file).replace(/^app\/\[locale\]\/?/, "")}`;
const printing = (files) => files.filter((file) => file !== BUTTON && PRINTS.test(readFileSync(path.join(ROOT, file), "utf8")));

describe("pages that print themselves", () => {
  const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "app", "components", "lib"], { cwd: ROOT, encoding: "utf8" })
    .split("\n")
    .filter((file) => /\.(jsx?|css)$/.test(file));
  const found = printing(files);

  it("finds the ones we know", () => {
    expect(found.length).toBeGreaterThanOrEqual(3);
  });

  it("each is a page under app/[locale] that the spec opens", () => {
    const missing = found.filter((file) => !file.startsWith("app/[locale]/") || !OPENED.has(addressOf(file)));
    expect(missing, "add it to e2e/flows/102-printed-pages.spec.ts").toEqual([]);
  });
});
