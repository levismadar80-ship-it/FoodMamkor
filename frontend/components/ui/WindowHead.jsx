// @ts-check
"use client";
/**
 * Module:   WindowHead
 * Purpose:  The top of every window: the title and the X on one line, both on
 *           the edges of the text under them, and a line of explanation.
 *           `centered`: a short window with one question and one button, as the
 *           sign-in prompt; one to choose or fill in starts at the start.
 * Does NOT: open, close or name the window (ui/Dialog.jsx, the caller).
 * Related:  components/ui/Dialog.jsx · e2e/_window-place-check.mjs measures it ·
 *           docs/DESIGN.md «The top of a window».
 * History:  MEH-4821 (Sapir 1/1/2027: seven places for the X in 65 windows).
 */
import { X } from "@phosphor-icons/react";
import Heading from "@/components/ui/Heading";
import IconButton from "@/components/ui/IconButton";

/**
 * @param {{ id?: string, title: import("react").ReactNode, onClose: () => void, closeLabel: string,
 *   closeTestId?: string, size?: 2 | 3, explainId?: string, children?: import("react").ReactNode, className?: string,
 *   autofocusClose?: boolean, centered?: boolean }} props
 */
export default function WindowHead({ id, title, onClose, closeLabel, closeTestId, size = 3, explainId, children = null, className = "", autofocusClose = false, centered = false }) {
  return (
    <div data-window-head={centered ? "centre" : "start"} className={`${centered ? "text-center" : ""} ${className}`.trim()}>
      <div className={`relative flex items-start gap-3 ${centered ? "px-8" : ""}`}>
        {/* Focusable by code: a pressed button that left with its row sends focus here. */}
        <Heading level={2} size={size} id={id} tabIndex={-1} className="m-0 min-w-0 flex-1 text-balance focus:outline-none">{title}</Heading>
        {/* 44px to the finger, the drawn X on the text's own edge. */}
        <IconButton label={closeLabel} onClick={onClose} data-testid={closeTestId} data-autofocus={autofocusClose || undefined}
          className={`${centered ? "absolute -top-2 -end-3" : "-my-2 -me-3"} flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-text hover:bg-green-50`}>
          <X size={20} aria-hidden="true" />
        </IconButton>
      </div>
      {children && <p id={explainId} className="mt-2 text-sm leading-relaxed text-fg-muted">{children}</p>}
    </div>
  );
}
