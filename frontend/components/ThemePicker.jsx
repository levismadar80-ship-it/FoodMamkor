// @ts-check
"use client";

// Purpose: the light / dark / automatic picker of the phone account sheet
// (MEH-4358). Writes the choice through lib/theme-choice.js.

import { useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { THEME_CHOICES, applyThemeChoice } from "@/lib/theme-choice";
import { useThemeChoice } from "@/lib/use-theme-choice";
import Pressable from "@/components/ui/Pressable";
import Box from "@/components/ui/Box";

/**
 * Module:   ThemePicker
 * Purpose:  MEH-4358 — «מראה: בהיר · כהה · אוטומטי», the three choices of
 *           Claude's own appearance setting (Sapir 06/12). Light is the
 *           default; automatic follows the device. One place only (Sapir
 *           06/12): the account menus. The phone sheet renders this; the
 *           desktop menu in Header.jsx shows the same three as menu rows.
 * Reuse:    not ui/PillChoice: its options are text pills with a controlled
 *           value, and these are page previews whose selection must be CSS
 *           from the first frame.
 * How:      a radio group of three buttons. A pick calls applyThemeChoice,
 *           which writes localStorage and <html data-theme>, and the CSS
 *           repaints at once. Which option looks selected is CSS too
 *           (app/globals.css «theme-opt»), read from the same attribute the
 *           pre-paint script set, so the first frame already shows the right
 *           one; aria-checked follows after hydration (useThemeChoice).
 *           One closed line, «מראה: בהיר», that opens the three choices
 *           (Sapir 06/12: it must not take the room of the rest), each a
 *           small preview of the page as in Claude's setting; automatic is
 *           split light / dark on the diagonal.
 * Related:  lib/theme-choice.js, lib/use-theme-choice.js, theme-colors.js
 *           (data-theme-preview scopes).
 *
 * @param {{ className?: string, toggleClassName?: string, icon?: import("react").ReactNode, tile?: boolean }} props
 *   toggleClassName / icon: the closed line, styled like its neighbours.
 *   tile: a small button among others in a grid (MEH-4821); the choices
 *   open under all of them, and the current one is said, not shown.
 */
export default function ThemePicker({ className = "", toggleClassName = "", icon = null, tile = false }) {
  const t = useTranslations("appearance");
  const labelId = useId();
  const listId = useId();
  const currentId = useId();
  const choice = useThemeChoice();
  const [open, setOpen] = useState(false);
  const refs = useRef(/** @type {(HTMLButtonElement | null)[]} */ ([]));

  // APG radio group: arrows move and select. In RTL the visual order is
  // reversed, so ArrowLeft goes forward.
  /** @param {import("react").KeyboardEvent} e @param {number} i */
  const onKeyDown = (e, i) => {
    const rtl = document.documentElement.dir === "rtl";
    const forward = rtl ? ["ArrowLeft", "ArrowDown"] : ["ArrowRight", "ArrowDown"];
    const back = rtl ? ["ArrowRight", "ArrowUp"] : ["ArrowLeft", "ArrowUp"];
    let step = 0;
    if (forward.includes(e.key)) step = 1;
    else if (back.includes(e.key)) step = -1;
    else return;
    e.preventDefault();
    const n = THEME_CHOICES.length;
    const to = (i + step + n) % n;
    applyThemeChoice(THEME_CHOICES[to]);
    refs.current[to]?.focus();
  };

  const current = THEME_CHOICES.map((value) => (
    <span key={value} className="theme-current" data-choice={value}>
      {t(value)}
    </span>
  ));
  const active = choice ?? "light";
  const options = THEME_CHOICES.map((value, i) => (
    <Pressable
      key={value}
      ref={(el) => {
        refs.current[i] = el;
      }}
      type="button"
      role="radio"
      aria-checked={choice === value}
      tabIndex={active === value ? 0 : -1}
      data-choice={value}
      onClick={() => applyThemeChoice(value)}
      onKeyDown={(e) => onKeyDown(e, i)}
      className={CARD_OPTION}
    >
      <ThemePreview mode={value} />
      {t(value)}
    </Pressable>
  ));

  return (
    <div className={tile ? "contents" : className} data-testid="theme-picker">
      <Pressable
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((v) => !v)}
        aria-describedby={tile ? currentId : undefined}
        className={toggleClassName}
      >
        {icon}
        <span>
          <span id={labelId}>{t("label")}</span>
          {!tile && <span><span aria-hidden="true">: </span>{current}</span>}
        </span>
        {!tile && <Chevron open={open} />}
      </Pressable>
      {/* A tile has room for its name only: what is chosen now is read after it. */}
      {tile && <span id={currentId} hidden>{current}</span>}
      <div
        id={listId}
        role="radiogroup"
        aria-labelledby={labelId}
        hidden={!open}
        className={`grid-cols-3 gap-2 pb-2 pt-1 ${tile ? "col-span-full" : ""} ${open ? "grid" : "hidden"}`}
      >
        {options}
      </div>
    </div>
  );
}

const CARD_OPTION =
  "theme-opt flex min-h-touch flex-col items-center gap-1 rounded-lg p-0.5 text-xs text-fg-muted transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

/** The preview card a choice is drawn as; the desktop menu draws the same. */
export { CARD_OPTION as THEME_CARD_OPTION };

/**
 * A circle half filled: the appearance icon of the account sheet row. Drawn
 * here, not imported from Phosphor, so the dozen test files that stub
 * @phosphor-icons/react with a fixed icon list need no new entry.
 */
export function ThemeIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.5">
      <circle cx="10" cy="10" r="7.5" />
      <path d="M10 2.5a7.5 7.5 0 0 1 0 15z" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** @param {{ open: boolean }} props */
function Chevron({ open }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className={`size-3.5 transition-transform ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 6l4 4 4-4" />
    </svg>
  );
}

/**
 * The small page drawn on a card: Mehamakor's own home, not a generic window
 * (Sapir 06/12) — the header pill with the real logo bloom (SeedMark), the headline, the
 * green call-to-action and two business cards with a photo. Light and dark
 * set their own colour scope (data-theme-preview); automatic lays the dark
 * one over the light one and cuts it on the diagonal. 4:3, the shape of the
 * previews in macOS and Claude's settings, so the page reads as a page.
 * @param {{ mode: string }} props
 */
export function ThemePreview({ mode }) {
  return (
    <Box as="span" corner="card" aria-hidden="true" className="theme-card-preview relative block aspect-[4/3] w-full overflow-hidden">
      <PreviewPage scope={mode === "dark" ? "dark" : "light"} />
      {mode === "system" && <PreviewPage scope="dark" className="theme-card-preview__half" />}
    </Box>
  );
}

/** A page in small, as a drawing: a bar with the seed, a title, two lines, a
 * button and two cards. Its fills are the page's own tokens, read inside
 * `data-theme-preview`, so it is always the colours of the look it stands for.
 * @param {{ scope: "light" | "dark", className?: string }} props */
function PreviewPage({ scope, className = "" }) {
  return (
    <svg data-theme-preview={scope} viewBox="0 0 80 60" className={`absolute inset-0 h-full w-full ltr:-scale-x-100 ${className}`.trim()}>
      <rect width="80" height="60" className="fill-background" />
      <g className="fill-surface">
        <rect x="5" y="5" width="70" height="9" rx="4.5" />
        <rect x="5" y="35" width="33" height="20" rx="3" />
        <rect x="42" y="35" width="33" height="20" rx="3" />
      </g>
      <g className="fill-green-100">
        <path d="M5 45v-7a3 3 0 0 1 3-3h27a3 3 0 0 1 3 3v7z" />
        <path d="M42 45v-7a3 3 0 0 1 3-3h27a3 3 0 0 1 3 3v7z" />
      </g>
      <g className="text-text" fill="currentColor">
        <rect x="52" y="8.5" width="12" height="2" rx="1" />
        <rect x="19" y="17" width="56" height="4" rx="2" />
      </g>
      <g className="text-fg-muted" fill="currentColor" opacity=".6">
        <rect x="33" y="23" width="42" height="2" rx="1" />
        <rect x="11" y="49" width="24" height="2" rx="1" />
        <rect x="48" y="49" width="24" height="2" rx="1" />
      </g>
      <rect x="47" y="27" width="28" height="5" rx="2.5" className="fill-primary" />
      <circle cx="69" cy="9.5" r="2.5" className="fill-primary" />
    </svg>
  );
}
