// @ts-check
"use client";

/**
 * Module:   ModerationStatusChip
 * Purpose:  The admin's own decision on a recipe or a workshop as one chip
 *           («ממתין», «דרוש תיקון», «מאושר», «נדחה»), the same words and
 *           colours in both queues.
 * Does NOT: show what Claude said about the content; the workshops queue has
 *           its own column for that.
 * Related:  app/[locale]/admin/recipes/page.js, app/[locale]/admin/experiences/page.js
 * History:  MEH-4467: a rejected workshop showed no decision at all.
 */

import { useTranslations } from "next-intl";

const LOOK = {
  pending: "bg-background-alt text-fg-muted",
  needs_revision: "bg-warning-100 text-warning-800",
  approved: "bg-green-50 text-primary",
  rejected: "bg-danger-50 text-danger-700",
};

/** A workshop calls the same decision by another code. */
const SAME_AS = /** @type {Record<string, keyof typeof LOOK>} */ ({ changes_requested: "needs_revision" });

/** @param {{ status?: string | null }} props */
export default function ModerationStatusChip({ status }) {
  const t = useTranslations("admin.recipes.status_labels");
  const known = SAME_AS[status ?? ""] ?? (Object.hasOwn(LOOK, status ?? "") ? /** @type {keyof typeof LOOK} */ (status) : "pending");
  return <span className={`text-compact px-2 py-1 rounded-full ${LOOK[known]}`}>{t(known)}</span>;
}
