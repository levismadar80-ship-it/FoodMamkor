// @ts-check
"use client";

/**
 * Purpose: The filter button in the header and the mobile home search; opens the filter sheet the page owns.
 */
import { Faders } from "@phosphor-icons/react";
import Pressable from "@/components/ui/Pressable";

/** The chrome and the mobile home search expose the same route-owned sheet. */
export default function DiscoveryFilterButton({ toolbar, testId = "header-discovery-filters", embedded = false, reserve = false, className = "" }) {
  // The slot is held only until the page registers; a page that registers with
  // no filters (MEH-3080) gets no empty slot.
  if (!toolbar?.onOpen) return reserve && !toolbar ? (
    <span aria-hidden="true" data-filter-slot-pending="" className="block h-11 w-touch shrink-0 pointer-events-none" />
  ) : null;
  return (
    <Pressable type="button" aria-haspopup="dialog" aria-controls={toolbar.panelId ?? "filter-sheet-panel"}
      aria-expanded={toolbar.open}
      aria-label={[toolbar.filterLabel, toolbar.scopeLabel, toolbar.count || ""].filter(Boolean).join(" · ")}
      onClick={(event) => { event.currentTarget.focus(); toolbar.onOpen?.(); }}
      className={`relative flex h-11 min-w-touch shrink-0 items-center justify-center text-primary focus-ring ${embedded ? "rounded-e-full before:absolute before:inset-y-2 before:start-0 before:border-s before:border-border before:content-['']" : "rounded-full border border-border bg-surface"} ${className}`}
      data-testid={testId}>
      <Faders size={20} aria-hidden="true" />
      {Boolean(toolbar.count) && (
        <span aria-hidden="true" className="absolute -end-0.5 -top-0.5 rounded-full bg-action-primary px-1 text-xs text-white numeric">
          {toolbar.count}
        </span>
      )}
    </Pressable>
  );
}
