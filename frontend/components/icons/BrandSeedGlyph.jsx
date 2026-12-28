// @ts-check
/**
 * Module:   BrandSeedGlyph
 * Purpose:  The logo's five seeds as a small glyph, for «הזמנה במהמקור»
 *           (site_orders): the chip, the card line and the map card. Sapir
 *           chose it over the square ShoppingBag on 15/12 (decision card):
 *           an order that goes through the site carries the site's own mark,
 *           the way Amazon marks Prime items with the Prime logo.
 * Touches:  nothing (pure presentational SVG; no hooks, no I/O).
 * Does NOT: import @phosphor-icons/react (lib/chip-icons.js imports this file,
 *           and many tests mock Phosphor with a short list); animate (that is
 *           BrandLoader).
 * Related:  lib/brand-seeds.js (the one source of the seed shape and colours).
 *
 * Takes Phosphor's render contract (size, className; `weight` is ignored) so
 * it slots into CHIP_ICON_COMPONENTS. On a solid selected chip (dark green
 * fill) the green seed would vanish, so the green seed reads the CSS variable
 * --seed-green, which a pressed button switches to the on-dark cream
 * (SEEDS_DARK[0]).
 */
import { SEED_PATH, SEED_ROTATIONS, SEEDS_LIGHT } from "@/lib/brand-seeds";

// Written out whole so Tailwind's scanner sees it. #F5F0E8 = SEEDS_DARK[0].fill
// (BrandSeedGlyph.test.jsx holds the two equal).
export const PRESSED_CREAM = "[button[aria-pressed=true]_&]:[--seed-green:#F5F0E8]";

/**
 * Like a Phosphor icon, it sets no aria-hidden of its own: a caller that shows
 * it beside a label passes `aria-hidden="true"`; a chip already wraps its glyph
 * in an aria-hidden span (lib/chip-icons.js), and a second one there doubled
 * the count home-01 asserts (one aria-hidden glyph per promoted chip).
 * @param {{ size?: number, className?: string, weight?: string, "aria-hidden"?: boolean | "true" | "false" }} props
 */
export function BrandSeedGlyph({ size = 16, className = "", "aria-hidden": ariaHidden }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="-48 -48 96 96"
      className={`${PRESSED_CREAM} ${className}`.trim()}
      aria-hidden={ariaHidden}
      focusable="false"
      data-glyph="brand-seeds"
    >
      {SEED_ROTATIONS.map((deg, i) => (
        <path
          key={deg}
          transform={`rotate(${deg})`}
          d={SEED_PATH}
          style={i === 0 ? { fill: `var(--seed-green, ${SEEDS_LIGHT[0].fill})` } : undefined}
          fill={SEEDS_LIGHT[i].fill}
        />
      ))}
    </svg>
  );
}
