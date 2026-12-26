// @ts-check
/**
 * Module:   DiscoveryBar
 * Purpose:  The one filter row of every discovery page, in one fixed order:
 *           city · «סינון» · chip row · an end control (a view toggle). From md
 *           up it is always ONE row; a page fills slots and cannot build a row
 *           of its own, so pages cannot drift apart (Sapir 15/12: «הכפתורים
 *           לא נראים מסודרים»; Airbnb DLS / Shopify Polaris: one shared
 *           component per pattern). Below md each page keeps its own phone
 *           placement through `className` and `slots`. From md the bar stays
 *           under the header while the list scrolls, as the header's own city
 *           and «סינון» do on a phone.
 * Does NOT: hold filter state, open dialogs, or decide which chips show.
 * Guard:    scripts/checks/discovery-bar-guard.sh (every discovery page uses
 *           it) · e2e/flows/76-discovery-bar-parity.spec.ts (one row on
 *           desktop, same controls on phone and desktop).
 */

import { DISCOVERY_PINNED_MD } from "@/components/ui/discovery-chip";

/** Slot order is the DOM order at every width (no CSS reorder, VisualOrderGuard). */
const SLOT_BASE = /** @type {const} */ ([
  ["city", "min-w-0 md:w-auto md:max-w-64 md:flex-none md:shrink-0"],
  ["filter", "relative shrink-0"],
  ["chipRow", "min-w-0 flex-1"],
  ["end", "shrink-0 md:ms-auto"],
]);

/**
 * @param {{
 *   city?: import("react").ReactNode, filter?: import("react").ReactNode,
 *   chipRow?: import("react").ReactNode, end?: import("react").ReactNode,
 *   className?: string, testId?: string, pinned?: boolean,
 *   slots?: { city?: string, filter?: string, chipRow?: string, end?: string },
 * }} props
 * className: the phone display and spacing (default "flex"); md+ is fixed.
 * pinned: false only where something around the bar already keeps it on screen.
 *   The bar sticks inside its parent, so the parent has to hold the list too.
 * slots: extra classes per slot wrapper, for a page's phone placement.
 */
export default function DiscoveryBar({ city = null, filter = null, chipRow = null, end = null, className = "flex", testId, pinned = true, slots = {} }) {
  const nodes = new Map([["city", city], ["filter", filter], ["chipRow", chipRow], ["end", end]]);
  const extra = new Map(Object.entries(slots));
  return (
    <div data-discovery-bar="" data-testid={testId} data-top-bar={pinned ? "from-md" : undefined}
      className={`${pinned ? `${DISCOVERY_PINNED_MD} md:py-2` : ""} ${className} min-w-0 items-center gap-2 md:flex md:flex-nowrap md:items-center md:gap-3`}>
      {SLOT_BASE.map(([name, base]) => nodes.get(name) ? (
        <div key={name} data-discovery-slot={name} className={`${base} ${extra.get(name) ?? ""}`.trim()}>{nodes.get(name)}</div>
      ) : null)}
    </div>
  );
}
