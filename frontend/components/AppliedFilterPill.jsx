// @ts-check
"use client";

import { X } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import Pressable from "@/components/ui/Pressable";

/** One visible, independently removable applied refinement across discovery.
 * @param {{ label: string, onRemove: () => void, testId?: string, className?: string }} props
 */
export default function AppliedFilterPill({ label, onRemove, testId, className = "" }) {
  const t = useTranslations("map.filter.aria");
  return (
    <Pressable type="button" onClick={onRemove} aria-label={t("remove", { label })} data-testid={testId}
      className={`inline-flex min-h-touch min-w-0 max-w-full items-center gap-1.5 rounded-full border border-primary bg-surface px-3 py-1 text-xs font-medium text-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${className}`}>
      <span className="truncate" title={label}>{label}</span>
      <X size={12} weight="bold" aria-hidden="true" className="shrink-0" />
    </Pressable>
  );
}
