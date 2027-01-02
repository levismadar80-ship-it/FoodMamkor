// @ts-check
"use client";

/**
 * Purpose: The filter button in the header and in home's search bar; opens the filter sheet the page owns.
 */
import { Faders } from "@phosphor-icons/react";
import { FLOATING_ICON } from "@/components/ui/FloatingShadow";
import { surfaceLook } from "@/components/ui/surface-look";
import Pressable from "@/components/ui/Pressable";

const LABELLED = "flex min-w-touch items-center justify-center gap-1.5 lg:px-4";

/** The chrome and home's search bar expose the same route-owned sheet.
 * `label`: the visible word from lg up (home's desktop bar has room for it). Its
 * width is held from the first frame, so the bar does not move on hydration. */
export default function DiscoveryFilterButton({ toolbar, testId = "header-discovery-filters", embedded = false, reserve = false, label = "", className = "" }) {
  // The slot is held only until the page registers; a page that registers with
  // no filters (MEH-3080) gets no empty slot, unless it asks to keep the place.
  if (!toolbar?.onOpen) return reserve && (!toolbar || toolbar.keepFilterSlot) ? (
    <span aria-hidden="true" data-filter-slot-pending="" className={`${label ? `invisible ${LABELLED}` : "block w-touch"} h-11 shrink-0 pointer-events-none`}>
      {label && <><Faders size={20} /><span className="hidden text-sm font-medium lg:inline">{label}</span></>}
    </span>
  ) : null;
  return (
    <Pressable type="button" aria-haspopup="dialog" aria-controls={toolbar.panelId ?? "filter-sheet-panel"}
      aria-expanded={toolbar.open}
      aria-label={[toolbar.filterLabel, toolbar.scopeLabel, toolbar.count || ""].filter(Boolean).join(" · ")}
      onClick={(event) => { event.currentTarget.focus(); toolbar.onOpen?.(); }}
      onPointerEnter={toolbar.onFilterIntent} onTouchStart={toolbar.onFilterIntent} onFocus={toolbar.onFilterIntent}
      className={`group relative ${label ? LABELLED : "flex min-w-touch items-center justify-center"} h-11 shrink-0 text-primary max-md:text-fg-muted focus-ring ${embedded ? "rounded-e-full max-md:before:hidden before:absolute before:inset-y-2 before:start-0 before:border-s before:border-border before:content-['']" : "rounded-full"} ${className}`}
      data-testid={testId}>
      <Faders size={20} aria-hidden="true" className={`max-md:size-[24px] ${FLOATING_ICON}`} />
      {label && <span className="hidden text-sm font-medium lg:inline">{label}</span>}
      {Boolean(toolbar.count) && (
        <span aria-hidden="true" className={`${surfaceLook("solid", "round")} absolute -end-0.5 -top-0.5 max-md:end-0.5 max-md:top-0.5 px-1 text-compact numeric`}>
          {toolbar.count}
        </span>
      )}
    </Pressable>
  );
}
