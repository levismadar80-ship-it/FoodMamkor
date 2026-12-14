"use client";

import { Faders } from "@phosphor-icons/react";
import Pressable from "@/components/ui/Pressable";

/** The chrome and the mobile home search expose the same route-owned sheet. */
export default function DiscoveryFilterButton({ toolbar, testId = "header-discovery-filters", className = "" }) {
  if (!toolbar?.onOpen) return null;
  return (
    <Pressable type="button" aria-haspopup="dialog" aria-controls={toolbar.panelId ?? "filter-sheet-panel"}
      aria-expanded={toolbar.open}
      aria-label={[toolbar.filterLabel, toolbar.scopeLabel, toolbar.count || ""].filter(Boolean).join(" · ")}
      onClick={(event) => { event.currentTarget.focus(); toolbar.onOpen?.(); }}
      className={`relative flex h-11 min-w-11 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-primary focus-ring ${className}`}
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
