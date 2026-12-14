// @ts-check
"use client";

import { X } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import Pressable from "@/components/ui/Pressable";

/** One visible, independently removable applied refinement across discovery.
 * @param {{ label: string, onRemove: () => void, testId?: string, className?: string, filterKey?: string, accessibleLabel?: string, labelTestId?: string, leading?: import("react").ReactNode, compact?: boolean }} props
 */
export default function AppliedFilterPill({ label, onRemove, testId, className = "", filterKey, accessibleLabel, labelTestId, leading, compact = false }) {
  const t = useTranslations("map.filter.aria");
  const contents = (
    <>
      {leading}
      <span className="truncate" title={label} data-testid={labelTestId}>{label}</span>
      <X size={12} weight="bold" aria-hidden="true" className="shrink-0" />
    </>
  );
  return (
    <Pressable type="button" onClick={onRemove} aria-label={accessibleLabel ?? t("remove", { label })} data-testid={testId} data-filter-key={filterKey}
      className={`group inline-flex min-w-0 max-w-full items-center rounded-full text-xs font-medium text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${compact
        ? "min-h-11"
        : "min-h-touch gap-1.5 border border-primary bg-surface px-3 py-1 hover:bg-primary/10"} ${className}`}>
      {compact ? (
        <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 group-hover:bg-primary/15" data-testid={testId ? `${testId}-visual` : undefined}>
          {contents}
        </span>
      ) : contents}
    </Pressable>
  );
}
