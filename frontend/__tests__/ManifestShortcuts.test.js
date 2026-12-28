// MEH-4793: the long-press shortcuts say what the menu says, in each language,
// and `id` equals the old default (start_url), so a phone that already has the
// site does not get a second one. Data files: nothing runs them (MEH-3531).
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import he from "../messages/he.json";
import en from "../messages/en.json";

const PUBLIC = path.join(__dirname, "..", "public");
const read = (f) => JSON.parse(fs.readFileSync(path.join(PUBLIC, f), "utf8"));

describe.each([["manifest.json", he, ""], ["manifest-en.json", en, "/en"]])("%s", (file, messages, prefix) => {
  const manifest = read(file);
  it("map and favorites, named as in the menu, with an icon that exists", () => {
    expect(manifest.shortcuts.map((s) => [s.name, s.url])).toEqual([
      [messages.nav.map, `${prefix}/map`], [messages.nav.favorites, `${prefix}/favorites`],
    ]);
    const icons = manifest.shortcuts.flatMap((s) => s.icons.map((i) => i.src));
    expect(icons.filter((src) => !fs.existsSync(path.join(PUBLIC, src)))).toEqual([]);
  });
  it("keeps the identity installed phones already have", () => {
    expect(manifest.id).toBe(manifest.start_url);
  });
});
