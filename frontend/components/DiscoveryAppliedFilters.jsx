// @ts-check
"use client";

/**
 * Purpose: The row of applied-filter tags on lists and the map, in one fixed order.
 */
import { useChipCopy } from "@/lib/use-chip-copy";
import AllergenNote from "@/components/AllergenNote";
import AppliedFilterPill from "@/components/AppliedFilterPill";
import { SupervisorFilterNote } from "@/components/KashrutSupervision";
import { FILTER_AXES, LISTING_CHIP_ORDER } from "@/lib/filter-taxonomy";

const canonicalOrder = new Map(LISTING_CHIP_ORDER.map((key, position) => [key, position]));

/** The same applied-filter anatomy, order, labels and remove action in discovery.
 * Every discovery surface uses the compact visual treatment over a full tap target.
 * Selection, fetching and navigation continue to belong to each list or map.
 */
export default function DiscoveryAppliedFilters({ chips, onRemove, pillTestId, classForChip = undefined }) {
  const withChipCopy = useChipCopy();
  const unique = [...new Map(chips.map((chip) => [chip.key, chip])).values()];
  unique.sort((a, b) => (canonicalOrder.get(a.key) ?? Infinity) - (canonicalOrder.get(b.key) ?? Infinity));
  return unique.map(withChipCopy).map((chip) => (
    <AppliedFilterPill key={chip.key} filterKey={chip.key} label={chip.label}
      testId={pillTestId(chip.key)} onRemove={() => onRemove(chip.key)}
      className={classForChip?.(chip.key)} />
  ));
}

/** MEH-4467: «השגחה של בד״ץ או רב» also finds businesses with no rabbinate certificate.
 * «ללא בוטנים» is the business's own word, so the list says to check with it.
 * Said on its own line: AppliedFiltersRow puts it under the row (/map's row
 * still puts it last, where basis-full breaks the line).
 * @param {{ applied: { key: string }[] }} props */
export function AppliedFiltersNote({ applied }) {
  const has = (/** @type {string} */ group) => applied.some((chip) => FILTER_AXES[chip.key]?.group === group);
  return (
    <>
      {has("supervisor") && <SupervisorFilterNote className="basis-full" />}
      {has("allergens") && <AllergenNote className="basis-full" />}
    </>
  );
}

/** The applied-filters line on /producers and home: ONE line on a phone.
 * Sapir 26/12: wrapped, «ניקוי הכול» fell to a line of its own under three
 * tags and the block took three lines above the categories. Below md the tags
 * and «ניקוי הכול» scroll sideways in one line (Airbnb, Etsy, Google Shopping
 * keep applied filters on one scrolling line on a phone); from md they wrap.
 * `note` (AppliedFiltersNote) is a sentence, so it goes on its own line below.
 * py-0.5 / -my-0.5: an overflow-x scroller also clips y, and the pills' focus
 * ring (ring-2) needs those 2px; ChipScrollRow keeps py-[3px] for the same reason.
 * `placeOnly`: the tags are said elsewhere, and the row keeps its height with
 * nothing on it. DO NOT drop the row instead when a list's answer comes: all the
 * controls under it jump up, and a tap already on its way hits nothing (issue 8593).
 * @param {{ testId: string, placeOnly?: boolean, note?: import("react").ReactNode, className?: string, children: import("react").ReactNode }} props */
export function AppliedFiltersRow({ testId, placeOnly = false, note = null, className = "", children }) {
  const live = placeOnly ? { "aria-hidden": true, inert: true } : { "data-testid": testId, "aria-live": /** @type {const} */ ("polite") };
  return (
    <div className={`[&:has(>div:empty)]:hidden ${placeOnly ? "invisible " : ""}${className}`} {...live}>
      <div className="flex items-center gap-1.5 empty:hidden max-md:-mx-4 max-md:-my-0.5 max-md:overflow-x-auto max-md:px-4 max-md:py-0.5 max-md:[&>*]:shrink-0 scrollbar-hide md:flex-wrap">
        {children}
      </div>
      {note}
    </div>
  );
}
