import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..");
const read = (f) => readFileSync(join(ROOT, f), "utf8");

// globals.css keeps room for the site's header above everything focus or a
// script scrolls to. A panel that scrolls its own list has no header above it:
// there the room pushed the picked row out of the list's window (map, 29/12).
const NO_ROOM = /:where\(([^{]*\[data-own-scroll\][^{]*)\)\s*:where\([^{]*\[id\]\)\s*\{\s*scroll-margin-top: 0;/;
// A list that fills its panel or stands still while the page moves.
const TAG = /<\w[^<>]*className="[^<>"]*overflow-y-auto[^<>"]*"/g;
const PANEL = /\b(?:flex-1|sticky)\b/;
const IN_WINDOW = /role="(?:dialog|listbox|menu)"|<Dialog\b/;

describe("a panel with its own scroll keeps no room for the site's header", () => {
  it("globals.css takes the room away inside it", () => {
    expect(read("app/globals.css")).toMatch(NO_ROOM);
  });

  it("the map's list on a phone carries the mark", () => {
    expect(read("components/MapBottomSheet.jsx")).toMatch(/data-testid="map-sheet-content"\s+data-own-scroll/);
  });

  it("the admin menu carries the mark (its file also holds a window, so the search below lets it by)", () => {
    expect(read("app/[locale]/admin/AdminLayoutClient.jsx")).toMatch(/<nav data-own-scroll/);
  });

  it("every such panel outside a window carries the mark", () => {
    const missing = [];
    let seen = 0;
    const files = ["app", "components"].flatMap((d) =>
      readdirSync(join(ROOT, d), { recursive: true }).map((f) => join(d, String(f))).filter((f) => /\.(jsx?|tsx)$/.test(f)));
    for (const f of files) {
      const text = read(f).replace(/\{\/\*[\s\S]*?\*\/\}|=>/g, "").split("\n").filter((line) => !line.trimStart().startsWith("//")).join("\n");
      for (const [tag] of text.matchAll(TAG)) {
        if (!PANEL.test(tag)) continue;
        seen += 1;
        if (!tag.includes("data-own-scroll") && !IN_WINDOW.test(text)) missing.push(f);
      }
    }
    expect(seen, "control: the search finds the panels").toBeGreaterThan(3);
    expect(missing).toEqual([]);
  });
});
