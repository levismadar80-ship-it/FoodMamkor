// @ts-check
"use client";

/**
 * Module:   ListFirstLoad
 * Purpose:  What an owner's list shows before it has an answer: the loading rows
 *           the page passes as children, or, when the read failed, «not loaded» with «נסו שוב». One branch on
 *           the page (`items === null`), so a failure cannot fall through to
 *           the empty state.
 * Does NOT: fetch, or show an empty list (ui/EmptyState.jsx).
 * Used by:  the dashboard's recipes and group buys.
 * Related:  ui/ListLoadError.jsx (the message), ../Skeleton.jsx SkeletonList (the rows).
 * History:  MEH-4467 (creation).
 */

import { useTranslations } from "next-intl";
import ListLoadError from "@/components/ui/ListLoadError";

/** @param {{ failed: boolean, onRetry: () => void, testId: string, children: import("react").ReactNode }} props */
export default function ListFirstLoad({ failed, onRetry, testId, children }) {
  const t = useTranslations("registration.list");
  if (failed) return <ListLoadError message={t("load_error")} onRetry={onRetry} testId={testId} />;
  return children;
}
