// @ts-check
"use client";

import { X } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import Pressable from "@/components/ui/Pressable";

/** One visible, independently removable applied refinement across discovery.
 * @param {{ label: string, onRemove: () => void, testId?: string, className?: string, filterKey?: string, accessibleLabel?: string, labelTestId?: string, leading?: import("react").ReactNode }} props
 */
export default function AppliedFilterPill({ label, onRemove, testId, className = "", filterKey, accessibleLabel, labelTestId, leading }) {
  const t = useTranslations("map.filter.aria");
  return (
    <Pressable type="button" onClick={onRemove} aria-label={accessibleLabel ?? t("remove", { label })} data-testid={testId} data-filter-key={filterKey}
      className={`inline-flex min-h-touch min-w-0 max-w-full items-center gap-1.5 rounded-full border border-primary bg-surface px-3 py-1 text-xs font-medium text-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${className}`}>
      {leading}
      <span className="truncate" title={label} data-testid={labelTestId}>{label}</span>
      <X size={12} weight="bold" aria-hidden="true" className="shrink-0" />
    </Pressable>
  );
}
