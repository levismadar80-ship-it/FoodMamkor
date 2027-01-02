import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * MEH-4821 (Sapir 2/1/2027): a box that opens over the page takes its look from
 * ui/floating-panel.js. Seven of them wrote it out, with four corner sizes.
 * Found by what makes one: a ground, a line and the floating shadow together.
 * Cannot see: a look put together from strings in two places.
 */
const ROOT = path.resolve(__dirname, "..");
// file → why its floating box has a look of its own. Exact: it only gets shorter.
const OWN_LOOK = {
  "components/ui/floating-panel.js": "the look itself",
  "components/pricing/PricingResultBar.jsx": "a bar that stays at the bottom of its page, a card with a green top",
};

/** Lines that write the look out. @param {string} src */
export function handPanels(src) {
  return src.split("\n").flatMap((line, i) => {
    if (/^\s*(\*|\/\/|\/\*|\{\/\*)/.test(line)) return [];
    const classes = [...line.matchAll(/["'`]([^"'`]*)["'`]/g)].map((m) => m[1].split(/\s+/));
    return classes.some((c) => c.includes("shadow-lg") && c.includes("border")
      && c.some((x) => /^bg-(surface|background)/.test(x)) && !c.includes("rounded-full")) ? [i + 1] : [];
  });
}

describe("MEH-4821 — a floating box has one look", () => {
  it("self-test", () => {
    expect(handPanels('<div className="absolute mt-1 bg-surface border border-border rounded-sm shadow-lg">')).toEqual([1]);
    expect(handPanels("<div className={`absolute ${FLOATING_PANEL} p-2`}>")).toEqual([]);
    // a round floating button, and a card that lies still
    expect(handPanels('<a className="fixed rounded-full border bg-surface shadow-lg">')).toEqual([]);
    expect(handPanels('<div className="rounded-lg border border-border bg-surface">')).toEqual([]);
  });

  it("no hand-drawn one, and a file that moved leaves the list", () => {
    const all = ["app", "components"].flatMap((d) => fs.readdirSync(path.join(ROOT, d), { recursive: true })
      .map((f) => `${d}/${String(f).split(path.sep).join("/")}`)
      .filter((f) => /\.jsx?$/.test(f) && !/\/dev\//.test(f)));
    expect(all.length).toBeGreaterThan(900);
    const found = all.flatMap((f) => handPanels(fs.readFileSync(path.join(ROOT, f), "utf8")).map((l) => `${f}:${l}`));
    expect([...new Set(found.map((h) => h.replace(/:\d+$/, "")))].sort(), found.join("\n")).toEqual(Object.keys(OWN_LOOK).sort());
  }, 60_000);
});
