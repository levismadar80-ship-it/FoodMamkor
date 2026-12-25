// @ts-check
"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import Pressable from "@/components/ui/Pressable";
import { clamp, MENU_PAD_PX } from "@/lib/panel-position";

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
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef(null);
  /** @type {import("react").RefObject<HTMLSpanElement | null>} */
  const bubbleRef = useRef(null);
  const tooltipId = useId();
  // MEH-2178: what `open` was BEFORE hover touched it, so a click can toggle
  // against the user's intent rather than against the hover state.
  //
  // The bug this replaces: onMouseEnter set open=true and onClick then read
  // that fresh `true` and toggled it straight back to false. A real browser
  // fires mouseenter -> pointerdown -> mousedown -> focus -> click, so the
  // opener and the toggle were fighting over one boolean and the toggle
  // always won. Result: dead glass on tap AND on click.
  const openBeforeHoverRef = useRef(false);

  // Hover is a mouse affordance only. Touch devices synthesize mouseenter
  // just before click, so an unguarded hover handler re-creates the same
  // race on mobile — which is where the ⓘ is actually used.
  const isMouse = (e) => e.pointerType === "mouse";

  useEffect(() => {
    if (!open) return;

    // Both of these close from OUTSIDE the trigger's own handlers, so they
    // must clear the baseline too. Otherwise Escape-then-click computes
    // !true === false and the click reads as a no-op (MEH-2178).
    const handleKey = (e) => {
      if (e.key === "Escape") {
        openBeforeHoverRef.current = false;
        setOpen(false);
      }
    };
    const handlePointerDown = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        openBeforeHoverRef.current = false;
        setOpen(false);
      }
    };

    document.addEventListener("keydown", handleKey);
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("keydown", handleKey);
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [open]);

  // The bubble is centred on the icon, and 224px wide: with the icon near the
  // edge of a phone its text ran off the screen (MEH-4467, /admin/settings at
  // 390). Moved sideways by as much as it takes to fit, before it is painted.
  useLayoutEffect(() => {
    const el = bubbleRef.current;
    if (!open || !el) return;
    el.style.translate = "";
    const { left, width } = el.getBoundingClientRect();
    const fits = clamp(MENU_PAD_PX, left, document.documentElement.clientWidth - width - MENU_PAD_PX);
    if (fits !== left) el.style.translate = `${fits - left}px`;
  }, [open, content, position]);

  return (
    <span className="relative inline-block align-middle" ref={wrapperRef}>
      <Pressable
        type="button"
        aria-label={triggerLabel}
        aria-expanded={open}
        aria-describedby={open ? tooltipId : undefined}
        onClick={() => {
          // Toggle the pre-hover baseline, not the current value.
          const next = !openBeforeHoverRef.current;
          openBeforeHoverRef.current = next;
          setOpen(next);
        }}
        onPointerEnter={(e) => {
          if (!isMouse(e)) return;
          openBeforeHoverRef.current = open;
          setOpen(true);
        }}
        onPointerLeave={(e) => {
          if (!isMouse(e)) return;
          openBeforeHoverRef.current = false;
          setOpen(false);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          openBeforeHoverRef.current = false;
          setOpen(false);
        }}
        className="tap-area inline-flex items-center justify-center w-4 h-4 mx-1 rounded-full border border-fg-muted/40 text-fg-muted text-2xs leading-none hover:bg-fg-muted/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary transition"
      >
        <span aria-hidden="true">i</span>
      </Pressable>
      {open && (
        <span
          ref={bubbleRef}
          id={tooltipId}
          role="tooltip"
          className={`pointer-events-none absolute z-tooltip whitespace-normal w-56 bg-text text-white text-2xs leading-relaxed rounded-sm px-[10px] py-[6px] shadow-lg ${POSITION_CLASSES[position] ?? POSITION_CLASSES.top}`}
        >
          {content}
        </span>
      )}
    </span>
  );
}
