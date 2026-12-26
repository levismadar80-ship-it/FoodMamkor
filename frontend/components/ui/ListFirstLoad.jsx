// @ts-check
"use client";

/**
 * Module:   ListFirstLoad
 * Purpose:  What an owner's list shows before it has an answer: rows that load,
 *           or, when the read failed, «not loaded» with «נסו שוב». One branch on
 *           the page (`items === null`), so a failure cannot fall through to
 *           the empty state.
 * Does NOT: fetch, or show an empty list (ui/EmptyState.jsx).
 * Used by:  the dashboard's recipes and group buys.
 * Related:  ui/ListLoadError.jsx (the message), Skeleton.jsx (the rows).
 * History:  MEH-4467 (creation).
 */

import { useTranslations } from "next-intl";
import ListLoadError from "@/components/ui/ListLoadError";
import { SkeletonList } from "@/components/Skeleton";

/** @param {{ failed: boolean, onRetry: () => void, testId: string, label: string }} props */
export default function ListFirstLoad({ failed, onRetry, testId, label }) {
  const t = useTranslations("registration.list");
  if (failed) return <ListLoadError message={t("load_error")} onRetry={onRetry} testId={testId} />;
  return <SkeletonList count={4} label={label} className="py-4" />;
}
