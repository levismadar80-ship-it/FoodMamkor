// @ts-check
// MEH-4821 (Sapir, 1/1/2027: the same kind of choice list looks the same
// everywhere). A tile that picks an answer is drawn by ui/PillChoice.jsx (one
// answer) or ui/ToggleChips.jsx (several), `tiles`. PaymentInfoEditor.jsx had
// drawn its own; this fails the next hand-written one.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");
const OWNERS = ["components/ui/PillChoice.jsx", "components/ui/ToggleChips.jsx"];
// Same shape, another job.
const OTHER_JOB = {
  "components/CalendarView.jsx": "the days of a month",
  "components/ThemePicker.jsx": "small previews of the site's look",
};

/** @param {string} code a file that picks (pressed or radio) and draws a round-cornered column */
const drawsTile = (code) =>
  /aria-pressed|role="radio"/.test(code) &&
  [...code.matchAll(/["'`]([^"'`\n]*)["'`]/g)].some(([, c]) => /\bflex-col\b/.test(c) && /\bitems-center\b/.test(c) && /\brounded-(md|lg)\b/.test(c) && /\bmin-h-/.test(c));

/** @param {string} dir @returns {string[]} */
const files = (dir) =>
  fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(`${dir}/${e.name}`) : e.name.endsWith(".jsx") ? [`${dir}/${e.name}`] : [],
  );

describe("a choice tile has one owner per kind", () => {
  it("sees the tile PaymentInfoEditor used to draw", () => {
    expect(drawsTile('<Pressable aria-pressed={on} className={`relative flex flex-col items-center min-h-[72px] rounded-lg ${on}`}>')).toBe(true);
  });

  it("no other file draws one", () => {
    const found = [...files("components"), ...files("app")].filter((f) => drawsTile(fs.readFileSync(path.join(ROOT, f), "utf8")));
    expect(found.filter((f) => !OWNERS.includes(f) && !(f in OTHER_JOB))).toEqual([]);
    expect(Object.keys(OTHER_JOB).filter((f) => !found.includes(f)), "no longer needed in OTHER_JOB").toEqual([]);
  });
});
