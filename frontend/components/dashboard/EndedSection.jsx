// @ts-check
"use client";

/**
 * Module:   EndedSection
 * Purpose:  An owner's list (group buys, workshops, events) in two parts:
 *           OwnerSplitList draws the running rows, or one line when none
 *           runs, and then EndedSection, the closed section that holds what
 *           ended or was cancelled.
 * States:   0 rows: nothing is drawn. 1 / many: closed, «הסתיימו (N)» /
 *           «בוטלו (N)» / «הסתיימו ובוטלו (N)» by what is inside; open: the
 *           rows. A native <details>, so find-in-page and lib/reveal-row.js
 *           can open it.
 * Does NOT: sort or pick the rows (lib/owner-lists.js), or draw a row.
 * Related:  app/[locale]/producer/dashboard/{group-buys,experiences,events}/page.js
 */

import { useTranslations } from "next-intl";
import DisclosureRow from "@/components/ui/DisclosureRow";

/** One row in the section: a line above it, no box of its own. */
export const ENDED_ROW = "border-t border-border py-4 scroll-mt-40 focus-ring";

/**
 * @param {{ count: number, hasPast: boolean, hasCancelled: boolean, children: import("react").ReactNode }} props
 */
function EndedSection({ count, hasPast, hasCancelled, children }) {
  const t = useTranslations("dashboard.producer.ended_section");
  if (count === 0) return null;
  const label = hasPast && hasCancelled ? "both" : hasCancelled ? "cancelled" : "past";
  return (
    // The caret turns by its own row only, so the sign-ups list inside a row
    // (RegistrationsList) keeps its own (ui/DisclosureRow).
    <DisclosureRow look="box" testId="ended-section" className="mt-4" label={<span className="font-medium numeric">{t(label, { count })}</span>}>
      <div className="px-4 pb-2">{children}</div>
    </DisclosureRow>
  );
}

/**
 * @param {{
 *   split: import("@/lib/owner-lists").OwnerSplit,
 *   renderRow: (row: any, ended: boolean) => import("react").ReactNode,
 *   noneActive: string,
 *   as?: "ul" | "div",
 *   gap?: string,
 * }} props `renderRow` gives a keyed <li> for "ul", a keyed block for "div"
 */
export function OwnerSplitList({ split, renderRow, noneActive, as: List = "ul", gap = "space-y-3" }) {
  const { active, ended, hasPast, hasCancelled } = split;
  return (
    <>
      {active.length > 0 ? (
        <List className={gap}>{active.map((row) => renderRow(row, false))}</List>
      ) : (
        <p className="text-sm text-fg-muted">{noneActive}</p>
      )}
      <EndedSection count={ended.length} hasPast={hasPast} hasCancelled={hasCancelled}>
        <List>{ended.map((row) => renderRow(row, true))}</List>
      </EndedSection>
    </>
  );
}
