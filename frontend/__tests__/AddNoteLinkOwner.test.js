// MEH-4821 (Sapir 1/1/2027, «למה בגדלים שונים»): the link that opens a note
// was built three times, in three sizes. Every text that starts with «+ הערה»
// is drawn by components/AddNoteLink.jsx, and only by it.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import he from "@/messages/he.json";

const ROOT = path.resolve(__dirname, "..");

/** The last part of every message key whose Hebrew opens a note. */
function noteKeys(node, found = new Set()) {
  for (const [key, value] of Object.entries(node)) {
    if (typeof value === "string") {
      if (/^\+\s*הערה/.test(value)) found.add(key);
    } else if (value && typeof value === "object") noteKeys(value, found);
  }
  return found;
}

/** Uses of those keys that are not the child of an <AddNoteLink>. */
function handBuilt(source, keys) {
  const rest = source.replaceAll(/<AddNoteLink\b[\s\S]*?<\/AddNoteLink>/g, "");
  return [...keys].filter((key) => rest.includes(`t("${key}")`));
}

const KEYS = noteKeys(he);
const files = ["components", "app"].flatMap((dir) =>
  fs.readdirSync(path.join(ROOT, dir), { recursive: true })
    .filter((name) => /\.jsx?$/.test(String(name)))
    .map((name) => path.join(dir, String(name))));

describe("one link opens a note", () => {
  it("finds the three texts, so a rename does not empty this check", () => {
    expect([...KEYS].toSorted()).toEqual(["add_line_note", "add_note", "note_open"]);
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
