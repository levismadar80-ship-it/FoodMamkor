/**
 * MEH-2093 chunk A — the address suggestion list must clear an inline Leaflet map.
 *
 * Why this guard exists: two consumers (RegisterProducerClient — register step 2,
 * LocationsEditor — dashboard locations) render AddressSearch as a sibling of a
 * MiniMap. Nothing between them creates a stacking context, so the map's panes
 * (leaflet.css:107, z-400) and its controls (globals.css, forced to z-1000/1001)
 * compete with the suggestion list in the PAGE-level stacking context. At the
 * original `z-50` the list lost and was clipped at the map's top edge.
 *
 * The bounds are derived from the two neighbours rather than restated, so a
 * future move of the header token cannot silently desync this test from the
 * ledger it encodes (.claude/rules/rtl.md § Map z-index tokens).
 */
import { FLOATING_PANEL } from "@/components/ui/floating-panel";
import fs from "node:fs";
import path from "node:path";
import { useState } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import AddressSearch from "@/components/AddressSearch";
import tailwindConfig from "../tailwind.config.js";
import { autocompleteAddresses, resolveSuggestion } from "@/lib/places";

vi.mock("@/lib/places", () => ({
  autocompleteAddresses: vi.fn(),
  resolveSuggestion: vi.fn(),
  newSessionToken: vi.fn(() => "sess-test"),
}));

const ROOT = path.resolve(__dirname, "..");

/**
 * MEH-3169: the scale is named tokens (`z-autocomplete`, `var(--z-map-controls)`)
 * defined once in tailwind.config.js. Resolve a name to its number through that
 * one object, so the bounds below still compare the values that render.
 */
const Z = tailwindConfig.theme.extend.zIndex;
function zOfName(name, where) {
  if (!(name in Z)) throw new Error(`${where}: "${name}" is not a token in tailwind.config.js zIndex`);
  return Number(Z[name]);
}

/**
 * Highest z-index Leaflet can put on screen inside one of our maps.
 *
 * Derived from globals.css rather than written down. The CI reviewer on the
 * chunk A PR caught that hardcoding it left one half of this test stale-able:
 * the header bound was read from source, so an edit to `globals.css`'s
 * attribution rule would silently leave the listbox buried under the
 * attribution while `1010 > 1001` kept the test green. Both bounds now move
 * with the code they describe.
 */
function leafletCeilingFromSource() {
  const css = fs.readFileSync(path.join(ROOT, "app/globals.css"), "utf8");
  const zs = [...css.matchAll(/z-index:\s*(?:(\d+)|var\(--z-([a-z0-9-]+)\))\s*!important/g)]
    .map((m) => (m[1] !== undefined ? Number(m[1]) : zOfName(m[2], "globals.css")));
  if (zs.length === 0) throw new Error("globals.css: no forced Leaflet z-index found");
  return Math.max(...zs);
}

/** The header's own token, read from source so this test tracks the real value. */
function headerZFromSource() {
  const src = fs.readFileSync(path.join(ROOT, "components/Header.jsx"), "utf8");
  const m = src.match(/sticky top-0 z-(?:\[(\d+)\]|([a-z][a-z0-9-]*))/);
  if (!m) throw new Error("Header.jsx: could not find the sticky header z token");
  return m[1] !== undefined ? Number(m[1]) : zOfName(m[2], "Header.jsx");
}

/** The listbox's z token, read off the element the component actually renders. */
function listboxZ(el) {
  const named = el.className.split(/\s+/).find((c) => /^z-[a-z]/.test(c) && c.slice(2) in Z);
  if (named) return zOfName(named.slice(2), "listbox");
  const m = el.className.match(/(?:^|\s)z-\[(\d+)\]/);
  if (!m) {
    const plain = el.className.match(/(?:^|\s)z-(\d+)(?:\s|$)/);
    if (plain) return Number(plain[1]); // Tailwind scale form, e.g. the old `z-50`
    throw new Error(`no z utility on the listbox: "${el.className}"`);
  }
  return Number(m[1]);
}

function Harness() {
  const [v, setV] = useState("");
  return (
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <AddressSearch id="addr" value={v} onChange={setV} onSelect={vi.fn()} />
    </NextIntlClientProvider>
  );
}

async function openListbox() {
  render(<Harness />);
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "שרה" } });
  await screen.findByRole("option", {}, { timeout: 2000 });
  return screen.getByRole("listbox");
}

beforeEach(() => {
  vi.clearAllMocks();
  autocompleteAddresses.mockResolvedValue([
    { id: 1, primary: "שרה", secondary: "רמת צבי · זכרון יעקב", provider: "nominatim", raw: {} },
  ]);
  resolveSuggestion.mockImplementation(async (s) => s.raw);
});

describe("AddressSearch suggestion list — stacking (MEH-2093 chunk A)", () => {
  it("paints above every layer an inline Leaflet map can produce", async () => {
    const z = listboxZ(await openListbox());
    // Fails at the original z-50 (50 > 1001 is false) — this is the assertion
    // that encodes the bug Sapir screenshotted on 16/08.
    expect(z).toBeGreaterThan(leafletCeilingFromSource());
  });

  it("stays below the global header, which must keep winning", async () => {
    const z = listboxZ(await openListbox());
    expect(z).toBeLessThan(headerZFromSource());
  });

  it("changes ONLY the z utility — every other class on the list is untouched", async () => {
    const el = await openListbox();
    // The map-less consumers (EventForm, ExperienceForm, admin ProducerForm) share
    // this exact element; asserting the non-z classes here asserts it for them too.
    const nonZ = el.className.split(/\s+/).filter((c) => !/^z-/.test(c));
    // The look is ui/floating-panel, the same for every box that opens over the page (MEH-4821).
    expect(nonZ).toEqual(["absolute", "mt-1", "w-full", ...FLOATING_PANEL.split(" "), "max-h-72", "overflow-auto"]);
    // exactly one z utility, never two competing ones
    expect(el.className.split(/\s+/).filter((c) => /^z-/.test(c))).toHaveLength(1);
  });
});
