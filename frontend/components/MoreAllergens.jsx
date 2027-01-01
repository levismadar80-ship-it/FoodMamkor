// @ts-check
"use client";

/**
 * Module:   MoreAllergens
 * Purpose:  The less common allergens behind «עוד אלרגיות», the same way in
 *           «התאמה אישית» and in the «סינון» panel (Sapir 1/1/2027: one list
 *           for customers and businesses, the common ones first).
 * Does NOT: decide which are common (backend app/allergens.py
 *           COMMON_ALLERGENS) or hold what is picked.
 * Related:  components/PersonalMatchSheet.jsx, components/FilterSheet.jsx.
 * History:  MEH-4821 (creation).
 */

import { useId, useState } from "react";
import { useTranslations } from "next-intl";

import ShowMore from "@/components/ui/ShowMore";

/**
 * Starts open when one of them is already picked; closed, it says how many are.
 * @param {{ picked: number, children: import("react").ReactNode, testId: string, className?: string }} props
 */
export default function MoreAllergens({ picked, children, testId, className = "" }) {
  const t = useTranslations("filters.sheet");
  const id = useId();
  const [open, setOpen] = useState(picked > 0);
  const label = t("more_allergens");
  return (
    <div className={className}>
      <ShowMore size="inline" expanded={open} aria-controls={id} data-testid={testId}
        onClick={() => setOpen(!open)} label={!open && picked > 0 ? `${label} (${picked})` : label} />
      <div id={id} hidden={!open} role="group" aria-label={label}>{children}</div>
    </div>
  );
}
