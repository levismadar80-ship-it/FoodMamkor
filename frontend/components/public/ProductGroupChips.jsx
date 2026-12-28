// @ts-check
"use client";
/**
 * Module:   ProductGroupChips
 * Purpose:  The business page's product filter by the owner's own groups
 *           (MEH-3055) — «הכל», one chip per group that holds products, and
 *           «עוד מוצרים» for products in no group. Etsy shows shop sections
 *           the same way: a short list of the seller's sections as filters.
 *           The row stays under the section tabs while the products scroll, and
 *           leaves with them (Sapir 28/12; the discovery pages pin theirs too,
 *           ui/discovery-chip.js DISCOVERY_PINNED). Not on a window under
 *           500px high (a phone on its side), where three bars fill the screen.
 * Does NOT: decide when it is shown (ProducerSections: 2+ groups with
 *           products) or the order (lib/product-display-order.js).
 * History:  MEH-3055 (creation); MEH-4572 («הכי מוזמנים», second after «הכל»)
 */
import { useRef } from "react";
import { useTranslations } from "next-intl";
import Pressable from "@/components/ui/Pressable";
import GroupIcon from "@/components/icons/GroupIcon";
import { groupIcon } from "@/lib/product-group-icons";

/** Sentinel for «עוד מוצרים» — never a real group id (those are UUIDs). */
export const UNGROUPED = "__ungrouped";
/** Sentinel for «הכי מוזמנים» (MEH-4572, lib/product-menu-filter.js). */
export const POPULAR = "__popular";

const PILL =
  "shrink-0 inline-flex items-center min-h-touch px-3.5 rounded-full border text-sm transition focus-visible:ring-2 focus-visible:ring-primary";

/**
 * @param {{
 *   groups: { id: string, name: string, icon?: string | null }[],
 *   withUngrouped: boolean,
 *   withPopular?: boolean,
 *   active: string | null,
 *   onChange: (id: string | null) => void,
 * }} props
 */
export default function ProductGroupChips({ groups, withUngrouped, withPopular = false, active, onChange }) {
  const t = useTranslations("producer.detail.sections.products");
  /** @type {{ id: string | null, label: import("react").ReactNode }[]} */
  const chips = [
    { id: null, label: t("groups_all") },
    ...(withPopular ? [{ id: POPULAR, label: t("groups_popular") }] : []),
    ...groups.map((g) => ({ id: g.id, label: <GroupLabel group={g} /> })),
    ...(withUngrouped ? [{ id: UNGROUPED, label: t("groups_other") }] : []),
  ];
  const startRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const barRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  /** A tap far down the list opens the picked group at its first product: the
   * new list may be shorter than where she is, and would leave her below it.
   * @param {string | null} id */
  const pick = (id) => {
    const start = startRef.current;
    const pinned = start && barRef.current && barRef.current.getBoundingClientRect().top > start.getBoundingClientRect().bottom + 1;
    if (pinned) start.scrollIntoView({ block: "start", behavior: "instant" });
    onChange(id);
  };
  return (
    <>
      <div ref={startRef} aria-hidden="true" className="scroll-mt-[calc(var(--chrome-top,82px)_+_var(--section-nav-h,49px))]" />
      <div
        ref={barRef}
        data-testid="product-group-bar"
        data-top-bar="always"
        className="[@media(min-height:500px)]:sticky top-[calc(var(--chrome-top,82px)_+_var(--section-nav-h,49px))] z-20 bg-background -mx-4 px-4 lg:mx-0 lg:px-0 pt-2 pb-1 mb-2"
      >
        <div
          role="group"
          aria-label={t("groups_aria")}
          data-testid="product-group-chips"
          className="flex gap-2 overflow-x-auto [scrollbar-width:thin] pb-1 -mx-1 px-1"
        >
          {chips.map((chip) => {
            const on = active === chip.id;
            return (
              <Pressable
                key={chip.id ?? "all"}
                type="button"
                aria-pressed={on}
                data-testid="product-group-chip"
                onClick={() => pick(chip.id)}
                className={`${PILL} ${
                  on
                    ? "bg-primary text-white border-primary"
                    : "bg-surface-card text-text border-border hover:border-primary/40"
                }`}
              >
                {chip.label}
              </Pressable>
            );
          })}
        </div>
      </div>
    </>
  );
}

/** The group's icon, when it has one, and its name. @param {{ group: { name: string, icon?: string | null } }} props */
function GroupLabel({ group }) {
  const icon = groupIcon(group);
  return (
    <>
      {icon && <GroupIcon id={icon} className="me-1.5" />}
      {group.name}
    </>
  );
}
