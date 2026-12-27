// @ts-check
"use client";
/**
 * Module:   ProductGroupChips
 * Purpose:  The business page's product filter by the owner's own groups
 *           (MEH-3055) — «הכל», one chip per group that holds products, and
 *           «עוד מוצרים» for products in no group. Etsy shows shop sections
 *           the same way: a short list of the seller's sections as filters.
 * Does NOT: decide when it is shown (ProducerSections: 2+ groups with
 *           products) or the order (lib/product-display-order.js).
 * History:  MEH-3055 (creation); MEH-4572 («הכי מוזמנים», second after «הכל»)
 */
import { useTranslations } from "next-intl";
import Pressable from "@/components/ui/Pressable";
import { chipLook } from "@/components/ui/chip-look";

/** Sentinel for «עוד מוצרים» — never a real group id (those are UUIDs). */
export const UNGROUPED = "__ungrouped";
/** Sentinel for «הכי מוזמנים» (MEH-4572, lib/product-menu-filter.js). */
export const POPULAR = "__popular";

/**
 * @param {{
 *   groups: { id: string, name: string }[],
 *   withUngrouped: boolean,
 *   withPopular?: boolean,
 *   active: string | null,
 *   onChange: (id: string | null) => void,
 * }} props
 */
export default function ProductGroupChips({ groups, withUngrouped, withPopular = false, active, onChange }) {
  const t = useTranslations("producer.detail.sections.products");
  /** @type {{ id: string | null, label: string }[]} */
  const chips = [
    { id: null, label: t("groups_all") },
    ...(withPopular ? [{ id: POPULAR, label: t("groups_popular") }] : []),
    ...groups.map((g) => ({ id: g.id, label: g.name })),
    ...(withUngrouped ? [{ id: UNGROUPED, label: t("groups_other") }] : []),
  ];
  return (
    <div
      role="group"
      aria-label={t("groups_aria")}
      data-testid="product-group-chips"
      className="flex gap-2 overflow-x-auto py-1 mb-3 -mx-1 px-1"
    >
      {chips.map((chip) => {
        const on = active === chip.id;
        return (
          <Pressable
            key={chip.id ?? "all"}
            type="button"
            aria-pressed={on}
            data-testid="product-group-chip"
            onClick={() => onChange(chip.id)}
            className={`${chipLook(on)} shrink-0`}
          >
            {chip.label}
          </Pressable>
        );
      })}
    </div>
  );
}
