import { describe, it, expect } from "vitest";
import { ATTRIBUTE_LABELS as RAW_ATTRIBUTE_LABELS } from "@/lib/attribute-labels";
import { CHIPS_CONFIG as RAW_CHIPS_CONFIG } from "@/lib/producer-filters";
import { TOGGLE_CHIPS as RAW_TOGGLE_CHIPS } from "@/lib/map-chips";
import { heChipCopy } from "./helpers/he-chip-copy";

// MEH-2748: the registries carry keys only; these are the chips as a Hebrew
// renderer sees them (real resolver over the shipped he.json).
const CHIPS_CONFIG = RAW_CHIPS_CONFIG.map(heChipCopy);
const TOGGLE_CHIPS = RAW_TOGGLE_CHIPS.map(heChipCopy);
const ATTRIBUTE_LABELS = Object.fromEntries(
  Object.entries(RAW_ATTRIBUTE_LABELS).map(([key, v]) => [key, heChipCopy({ key, ...v })]),
);

// MEH-1082 [T-C]: the /producers filter row and the /map filter chips share one
// label source (ATTRIBUTE_LABELS) so the taxonomy reads identically on both
// surfaces. These tests pin that parity + the two surface-specific exceptions.

const SHARED = Object.keys(ATTRIBUTE_LABELS);

describe("unified attribute labels (MEH-1082)", () => {
  it("/producers CHIPS_CONFIG uses the shared label for every shared key", () => {
    for (const key of SHARED) {
      const chip = CHIPS_CONFIG.find((c) => c.key === key);
      expect(chip, `CHIPS_CONFIG missing ${key}`).toBeDefined();
      expect(chip.label).toBe(ATTRIBUTE_LABELS[key].label);
    }
  });

  it("/map TOGGLE_CHIPS uses the shared label for every shared key", () => {
    for (const key of SHARED) {
      const chip = TOGGLE_CHIPS.find((c) => c.key === key);
      expect(chip, `TOGGLE_CHIPS missing ${key}`).toBeDefined();
      expect(chip.label).toBe(ATTRIBUTE_LABELS[key].label);
    }
  });

  it("the two surfaces render identical labels for every shared attribute", () => {
    for (const key of SHARED) {
      const producersLabel = CHIPS_CONFIG.find((c) => c.key === key).label;
      const mapLabel = TOGGLE_CHIPS.find((c) => c.key === key).label;
      expect(producersLabel, `parity mismatch for ${key}`).toBe(mapLabel);
    }
  });

  // MEH-1418 set this to "רישוי מאומת" so the label named WHAT was verified,
  // replacing a vague "מאומתים". MEH-2214 shortens it to "מאומת" so the filter,
  // the badge and the seal say one word for one axis.
  //
  // That trade is deliberate and it is NOT free: the label alone no longer
  // names the document. What carries MEH-1418's intent now is the FilterSheet
  // row's explanation, which falls back to BADGE_CONFIG.verified.tooltip
  // ("בית העסק הציג מסמך רישוי או אישור פטור רשמי") because the
  // axis declares subtext: null. The assertion below is renamed to describe
  // what it actually checks -- a name claiming "names WHAT was verified" while
  // asserting a word that does not would be the coverage-claim failure
  // .claude/rules/testing.md names.
  it("MEH-2214: verified label is one word, identical on every surface", () => {
    expect(ATTRIBUTE_LABELS.verified.label).toBe("מאומת");
    expect(CHIPS_CONFIG.find((c) => c.key === "verified")?.label).toBe("מאומת");
    expect(TOGGLE_CHIPS.find((c) => c.key === "verified")?.label).toBe("מאומת");
  });

  it("MEH-1418: kosher label unified across surfaces (Sapir-LOCKED, MEH-1087)", () => {
    // kosher joined the shared map — /producers + /map now read identically.
    expect(ATTRIBUTE_LABELS.kosher.label).toBe("כשרות מאומתת");
    expect(CHIPS_CONFIG.find((c) => c.key === "kosher")?.label).toBe("כשרות מאומתת");
    expect(TOGGLE_CHIPS.find((c) => c.key === "kosher")?.label).toBe("כשרות מאומתת");
  });

  // MEH-2767 (Sapir 06/11): grass_fed is on every surface now — it was a
  // /map-local leftover of MEH-1082, not a decision.
  it("grass_fed is shared, with the same label on /map", () => {
    expect(ATTRIBUTE_LABELS.grass_fed).toBeDefined();
    expect(TOGGLE_CHIPS.find((c) => c.key === "grass_fed")?.label).toBe("גראס פד");
  });

  it("the unified attribute labels carry no emoji/glyph (MEH-657)", () => {
    // Text-only invariant: no chars outside the Hebrew block, spaces and the
    // brackets of «יורה דעה (הרב מחפוד)», and the numbers of «מוצר עד 30 ₪» (MEH-4467).
    // MEH-1507: entries are objects now — assert on the `label` field.
    // MEH-2677: the "100% " prefix exemption (MEH-1508) went with the
    // prefix — «צמחוני» / «טבעוני» are plain Hebrew, so no exemption remains.
    for (const entry of Object.values(ATTRIBUTE_LABELS)) {
      expect(entry.label).toMatch(/^[֐-׿ ()\d₪\u00a0]+$/);
    }
  });
});
