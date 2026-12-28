// @ts-check
"use client";

/**
 * Module:   OwnerItemState
 * Purpose:  What an owner's edit screen shows until its form can be drawn:
 *           loading, «not found», or «did not load» with «נסו שוב».
 * Does NOT: read the item (lib/use-owner-item.js).
 * Used by:  producer/dashboard/{events,experiences,recipes}/[id]/edit/page.js
 * History:  MEH-4467 (creation).
 */

import { useTranslations } from "next-intl";
import { SkeletonForm } from "@/components/Skeleton";
import ListLoadError from "@/components/ui/ListLoadError";

/** @param {{ problem: null | "missing" | "failed", onRetry: () => void, missingText: string, loadingText: string }} props */
export default function OwnerItemState({ problem, onRetry, missingText, loadingText }) {
  const t = useTranslations("errors.boundary");
  if (problem === "missing") return <p className="text-fg-muted">{missingText}</p>;
  if (problem === "failed") return <ListLoadError message={t("message")} onRetry={onRetry} testId="owner-item-load-failed" />;
  return <SkeletonForm fields={5} label={loadingText} className="py-4" />;
}
