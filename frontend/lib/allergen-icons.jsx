// @ts-check
/**
 * Module:   allergen-icons
 * Purpose:  The icon of each allergen in the tile questions. Phosphor has no
 *           peanut, sesame, soy and others, so those are drawn here on its
 *           256 grid with its regular line (16, round ends), to stand beside
 *           its own Grains, Egg, Fish and Shrimp.
 * Does NOT: stand alone. The allergen's name is always written beside it: an
 *           icon is a help to find the word, never the declaration.
 * Related:  components/AllergenPicker.jsx · components/PersonalMatchSheet.jsx ·
 *           components/dashboard/ProductMoreFields.jsx ·
 *           lib/choice-icons.js (the other tile questions' icons)
 * History:  MEH-4821 (Sapir 1/1/2027: icons for all allergens, one style).
 */
import { Egg, Fish, Flask, Grains, Prohibit, Shrimp } from "@phosphor-icons/react";

/** @param {import("react").ReactNode} shape */
const drawn = (shape) => (
  <svg viewBox="0 0 256 256" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="16" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {shape}
  </svg>
);

/** A heap of seeds over a bowl: [x, y, turn]. */
const SEEDS = [[72, 92, -25], [110, 84, 10], [150, 88, -10], [188, 94, 25], [92, 40, 20], [132, 34, -15], [168, 44, 15]];
const SEED = "M0-26c10 14 15 22 15 32a15 15 0 0 1-30 0c0-10 5-18 15-32Z";
const PETALS = "M128 92c-28 0-38-14-38-34 24 0 38 12 38 34 0-22 14-34 38-34 0 20-10 34-38 34Z";

/** @type {Record<string, import("react").ReactNode>} */
const ICONS = {
  none: <Prohibit size={24} aria-hidden="true" />,
  gluten: <Grains size={24} aria-hidden="true" />,
  eggs: <Egg size={24} aria-hidden="true" />,
  fish: <Fish size={24} aria-hidden="true" />,
  crustaceans: <Shrimp size={24} aria-hidden="true" />,
  sulphites: <Flask size={24} aria-hidden="true" />,
  milk: drawn(<path d="M100 24h56M108 24v36c0 24-28 32-28 64v92a16 16 0 0 0 16 16h64a16 16 0 0 0 16-16v-92c0-32-28-40-28-64V24M80 148h96" />),
  tree_nuts: drawn(<path d="M52 108c0 62 40 92 76 120 36-28 76-58 76-120M32 108c0-48 44-72 96-72s96 24 96 72ZM84 144c4 16 10 26 20 36" />),
  peanuts: drawn(
    <g transform="rotate(35 128 128)">
      <path d="M128 20c28 0 46 20 46 46 0 22-14 34-14 52s26 28 26 62c0 34-26 56-58 56s-58-22-58-56 26-44 26-62-14-30-14-52c0-26 18-46 46-46ZM128 66v0M108 172v0M148 172v0M128 202v0" />
    </g>,
  ),
  sesame: drawn(
    <>
      <path d="M24 128h208c0 56-44 96-104 96S24 184 24 128Z" />
      {SEEDS.map(([x, y, turn]) => (
        <path key={x} d={SEED} transform={`translate(${x} ${y}) rotate(${turn})`} fill="currentColor" strokeWidth="6" />
      ))}
    </>,
  ),
  soy: drawn(
    <g transform="rotate(-40 128 128)">
      <path d="M12 128c28-42 66-50 116-50s88 8 116 50c-28 42-66 50-116 50s-88-8-116-50Z" />
      <circle cx="76" cy="128" r="20" />
      <circle cx="128" cy="128" r="20" />
      <circle cx="180" cy="128" r="20" />
    </g>,
  ),
  fava_beans: drawn(<path d="M84 44c48-22 116 10 126 74 8 58-38 100-82 90-30-7-28-34-44-50-20-20-48-24-48-58 0-26 20-44 48-56ZM100 80c-16 4-26 14-26 26" />),
  molluscs: drawn(<path d="M104 208c-48-20-80-52-80-96a104 84 0 0 1 208 0c0 44-32 76-80 96l8 16H96ZM128 200V76M108 200 76 88M148 200l32-112" />),
  celery: drawn(<path d="M92 232 80 116M128 232V116M164 232l12-116M92 232h72M84 116a34 34 0 1 1 8-64 40 40 0 0 1 72 0 34 34 0 1 1 8 64Z" />),
  mustard: drawn(<path d="M116 24h24l10 48h-44ZM88 72h80a16 16 0 0 1 16 16v128a16 16 0 0 1-16 16H88a16 16 0 0 1-16-16V88a16 16 0 0 1 16-16ZM72 120h112M72 184h112" />),
  lupin: drawn(
    <>
      <path d="M128 92v144M128 36v-12" />
      <path d={PETALS} transform="translate(0 -12)" />
      <path d={PETALS} transform="translate(0 40)" />
      <path d={PETALS} transform="translate(0 92)" />
    </>,
  ),
};

/**
 * The options of an allergen question, each with its icon and its word.
 * @param {string[]} codes @param {(code: string) => string} labelOf
 */
export const allergenOptions = (codes, labelOf) => codes.map((code) => ({ value: code, label: labelOf(code), icon: ICONS[code] }));
