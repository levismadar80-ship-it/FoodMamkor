// MEH-4821 (Sapir 1/1/2027, «למה בגדלים שונים»): the link that opens a note
// was built three times, in three sizes. Each of the three
// is drawn by components/AddNoteLink.jsx, and only by it.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import he from "@/messages/he.json";

const ROOT = path.resolve(__dirname, "..");

/** The words that open a note. */
const KEYS = new Set(["line_note", "add_note", "note_open"]);

/** Those words drawn inside anything but an <AddNoteLink>. */
function handBuilt(source, keys) {
  const rest = source.replaceAll(/<AddNoteLink\b[\s\S]*?<\/AddNoteLink>/g, "");
  return [...keys].filter((key) => new RegExp(`>\\s*\\{t\\("${key}"\\)\\}`).test(rest));
}

const files = ["components", "app"].flatMap((dir) =>
  fs.readdirSync(path.join(ROOT, dir), { recursive: true })
    .filter((name) => /\.jsx?$/.test(String(name)))
    .map((name) => path.join(dir, String(name))));

describe("one link opens a note", () => {
  it("the three texts exist, so a rename does not empty this check", () => {
    const words = JSON.stringify(he);
    for (const key of KEYS) expect(words, key).toMatch(new RegExp(`"${key}":"הערה ל`));
  });

  it("a hand-built one is caught, a shared one is not", () => {
    expect(handBuilt('<Button size="sm">{t("add_note")}</Button>', KEYS)).toEqual(["add_note"]);
    expect(handBuilt('<AddNoteLink testId="x">{t("add_note")}</AddNoteLink>', KEYS)).toEqual([]);
  });

  it("no file builds its own", () => {
    const bad = files.flatMap((file) =>
      handBuilt(fs.readFileSync(path.join(ROOT, file), "utf8"), KEYS).map((key) => `${file}: ${key}`));
    expect(bad, "use components/AddNoteLink.jsx").toEqual([]);
  });
});
