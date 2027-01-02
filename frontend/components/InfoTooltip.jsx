// @ts-check
"use client";

import { useId, useRef } from "react";
import { useTranslations } from "next-intl";
import Pressable from "@/components/ui/Pressable";
import { useInsideScreen } from "@/lib/use-inside-screen";
import { useBubbleOpen } from "@/lib/use-bubble-open";
import { uiNames } from "@/components/ui/UiNames";

const POSITION_CLASSES = {
  top: "bottom-full left-1/2 -translate-x-1/2 mb-2", // rtl-ok: horizontal center, direction-neutral
  bottom: "top-full left-1/2 -translate-x-1/2 mt-2", // rtl-ok: horizontal center, direction-neutral
  start: "end-full top-1/2 -translate-y-1/2 me-2",
  end: "start-full top-1/2 -translate-y-1/2 ms-2",
};

/** @param {{ content: import("react").ReactNode, label?: string, position?: "top"|"bottom"|"start"|"end" }} props */
export default function InfoTooltip({
  content,
  label,
  position = "top",
}) {
  const t = useTranslations("common.info_tooltip");
  const triggerLabel = label ?? t("trigger_aria");
  /** @type {import("react").RefObject<HTMLSpanElement | null>} */
  const wrapperRef = useRef(null);
  /** @type {import("react").RefObject<HTMLSpanElement | null>} */
  const bubbleRef = useRef(null);
  const tooltipId = useId();
  const { open, triggerProps } = useBubbleOpen(wrapperRef);

  useInsideScreen(bubbleRef, open && (position === "top" || position === "bottom"), content);

  return (
    <span className="relative inline-block align-middle" ref={wrapperRef}>
      <Pressable
        type="button"
        aria-label={triggerLabel}
        aria-expanded={open}
        aria-describedby={open ? tooltipId : undefined}
        {...triggerProps}
        className="tap-area inline-flex items-center justify-center w-4 h-4 mx-1 rounded-full border border-fg-muted/40 text-fg-muted text-2xs leading-none hover:bg-fg-muted/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary transition"
      >
        <span aria-hidden="true">i</span>
      </Pressable>
      {open && (
        <span
          ref={bubbleRef}
          id={tooltipId}
          role="tooltip"
          className={`pointer-events-none absolute z-tooltip whitespace-normal w-56 max-w-[calc(100vw-16px)] bg-text text-white text-xs leading-relaxed rounded-sm px-[10px] py-[6px] shadow-lg ${POSITION_CLASSES[position] ?? POSITION_CLASSES.top}`}
        >
          {uiNames(content)}
        </span>
      )}
    </span>
  );
}
