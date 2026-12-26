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
import StatePill from "@/components/ui/StatePill";

const TONE = { pending: "warning", needs_revision: "warning", approved: "success", rejected: "error" };

/** A workshop calls the same decision by another code. */
const SAME_AS = /** @type {Record<string, keyof typeof TONE>} */ ({ changes_requested: "needs_revision" });

/** @param {{ status?: string | null }} props */
export default function ModerationStatusChip({ status }) {
  const t = useTranslations("admin.recipes.status_labels");
  const known = SAME_AS[status ?? ""] ?? (Object.hasOwn(TONE, status ?? "") ? /** @type {keyof typeof TONE} */ (status) : "pending");
  return <StatePill tone={TONE[known]}>{t(known)}</StatePill>;
}
