// @ts-check
"use client";

/**
 * Module:   ui/HelpMark
 * Purpose:  One explanation next to a word: a 20px «?» in a 44px tap area.
 *           `panel="inline"` opens a panel under the line; `panel="float"`
 *           opens a bubble over the page (a table header, a tight row).
 * Used by:  FieldHelpLabel, and headings in the dashboard and the admin.
 * Does NOT: draw the word beside it, name an icon (ui/Tooltip), or hold rich
 *           actions (ui/Popover). Float is built on ui/Popover, whose panel
 *           also closes when the page scrolls.
 * History:  MEH-4467 (28/12/2026)
 */

import { forwardRef, useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import Popover from "./Popover";
import Pressable from "./Pressable";

const FOCUS = "rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-primary";
/** Time to cross the gap between the mark and its bubble with the mouse. */
const HOVER_CLOSE_MS = 150;

function Mark() {
  return (
    <span aria-hidden="true" className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-primary text-compact font-bold text-primary">
      ?
    </span>
  );
}

/** A panel under the line. Returns the button and the panel as two siblings:
 * a flex row around them needs `flex-wrap`, and the panel takes its own line.
 * @param {{ name: string, panelId?: string, testId?: string, children: import("react").ReactNode }} props */
function InlineHelp({ name, panelId, testId, children }) {
  const [open, setOpen] = useState(false);
  const ownId = useId();
  const id = panelId ?? ownId;
  return (
    <>
      <Pressable
        data-testid={testId}
        aria-label={name}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((was) => !was)}
        className={`min-h-touch min-w-touch -my-3 inline-flex items-center justify-center align-middle ${FOCUS}`}
      >
        <Mark />
      </Pressable>
      {/* Kept mounted so aria-controls and a field's aria-describedby resolve.
          `block` only when open: a display class would beat `hidden`. The width
          cap is on the box inside: on the flex item it would let the panel sit
          beside the mark instead of under the line. */}
      <span id={id} hidden={!open} className={open ? "block basis-full" : undefined}>
        <span className="mt-1 block max-w-read rounded-md bg-background-alt border border-border px-3 py-2 text-start text-sm font-normal leading-relaxed text-text">
          {children}
        </span>
      </span>
    </>
  );
}

/** The bubble's text. Mounted only while the bubble is open, so it says when.
 * @param {{ id: string, onOpenChange: (open: boolean) => void, children: import("react").ReactNode }} props */
function BubbleText({ id, onOpenChange, children }) {
  useEffect(() => {
    onOpenChange(true);
    return () => onOpenChange(false);
  }, [onOpenChange]);
  return (
    <span id={id} className="block text-sm font-normal">
      {children}
    </span>
  );
}

/** The mark as Popover's trigger (Popover adds ref, id, onClick, aria-expanded). */
const FloatMark = forwardRef(function FloatMark(/** @type {any} */ { className = "", describedBy, ...rest }, ref) {
  return (
    <Pressable
      ref={ref}
      {...rest}
      aria-describedby={describedBy}
      tapArea
      className={`inline-flex items-center justify-center align-middle ${FOCUS} ${className}`}
    >
      <Mark />
    </Pressable>
  );
});

/** @param {{ name: string, testId?: string, children: import("react").ReactNode }} props */
function FloatHelp({ name, testId, children }) {
  const textId = useId();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(/** @type {HTMLSpanElement | null} */ (null));
  // Opened by the mouse passing over, and not yet held by a click.
  const byHover = useRef(false);
  const closing = useRef(/** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined));
  // Closed by any way (Escape, outside, scroll): the hover is over too. From
  // the state, not the bubble's cleanup, which strict mode also runs on open.
  useEffect(() => {
    if (!open) byHover.current = false;
  }, [open]);
  useEffect(() => () => clearTimeout(closing.current), []);
  const button = () => wrapRef.current?.querySelector("button");

  // Popover opens by click only, so the mouse clicks the mark for the reader.
  // React events cross the portal, so the bubble counts as «still over it».
  const enter = (/** @type {import("react").PointerEvent} */ event) => {
    if (event.pointerType !== "mouse") return;
    clearTimeout(closing.current);
    if (open) return;
    button()?.click();
    byHover.current = true;
  };
  const leave = (/** @type {import("react").PointerEvent} */ event) => {
    if (event.pointerType !== "mouse" || !byHover.current) return;
    closing.current = setTimeout(() => {
      if (!byHover.current) return;
      byHover.current = false;
      button()?.click();
    }, HOVER_CLOSE_MS);
  };
  // A real click on a hovered-open mark keeps it open instead of closing it
  // (the MEH-2178 race: hover opens, the same click would toggle it shut).
  const hold = (/** @type {import("react").MouseEvent} */ event) => {
    if (!byHover.current || !button()?.contains(/** @type {Node} */ (event.target))) return;
    byHover.current = false;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <span ref={wrapRef} className="inline-block align-middle" onPointerEnter={enter} onPointerLeave={leave} onClickCapture={hold}>
      <Popover
        overlay
        contentClassName="w-56 max-w-[calc(100vw-16px)]"
        trigger={<FloatMark data-testid={testId} aria-label={name} describedBy={open ? textId : undefined} />}
      >
        <BubbleText id={textId} onOpenChange={setOpen}>
          {children}
        </BubbleText>
      </Popover>
    </span>
  );
}

/**
 * @param {{ label: string, help: import("react").ReactNode, panel?: "inline" | "float", panelId?: string, testId?: string }} props
 *   help: the explanation (the same prop as FieldHelpLabel's).
 *   label: what it explains; the button is named «מה זה? <label>».
 *   panelId (inline only): the panel's id, for a field's aria-describedby.
 */
export default function HelpMark({ label, help, panel = "inline", panelId, testId }) {
  const translate = useTranslations("whats_this");
  const name = `${translate("trigger")} ${label}`;
  if (panel === "float") {
    return (
      <FloatHelp name={name} testId={testId}>
        {help}
      </FloatHelp>
    );
  }
  return (
    <InlineHelp name={name} panelId={panelId} testId={testId}>
      {help}
    </InlineHelp>
  );
}
