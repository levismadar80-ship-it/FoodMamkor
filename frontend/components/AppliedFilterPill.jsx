// @ts-check
"use client";

/**
 * Purpose: One removable tag of an applied filter, the same look on every discovery page.
 */
import { X } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import Pressable from "@/components/ui/Pressable";
import { surfaceLook } from "@/components/ui/surface-look";

/** One visible, independently removable applied refinement across discovery.
 * One look everywhere (15/12, Sapir): a filled tint pill inside a 44px tap
 * target. The white bordered variant made the map's location tag look like a
 * different kind of control from the filter tags on home and the lists.
 * `accessibleLabel` replaces the default «remove {label}» and must contain the
 * visible label: a person who speaks to the phone says the words on the tag
 * (WCAG 2.5.3, axe label-content-name-mismatch).
 * @param {{ label: string, onRemove: () => void, testId?: string, className?: string, filterKey?: string, accessibleLabel?: string, labelTestId?: string, leading?: import("react").ReactNode }} props
 */
export default function AppliedFilterPill({ label, onRemove, testId, className = "", filterKey, accessibleLabel, labelTestId, leading }) {
  const t = useTranslations("map.filter.aria");
  return (
    <Pressable type="button" onClick={onRemove} aria-label={accessibleLabel ?? t("remove", { label })} data-testid={testId} data-filter-key={filterKey} data-applied-filter=""
      className={`group inline-flex min-h-touch min-w-0 max-w-full items-center rounded-full text-xs font-medium text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${className}`}>
      <span className={`${surfaceLook("tint", "round", "none")} inline-flex min-w-0 items-center gap-1.5 px-2.5 py-1 group-hover:bg-primary/15`} data-testid={testId ? `${testId}-visual` : undefined}>
        {leading}
        <span className="truncate" title={label} data-testid={labelTestId}>{label}</span>
        <X size={12} weight="bold" aria-hidden="true" className="shrink-0" />
      </span>
    </Pressable>
  );
}
