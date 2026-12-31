// @ts-check
"use client";
/**
 * Module:   MarkedText
 * Purpose:  Words with one drawn symbol beside them: an arrow forward
 *           (`next`), an arrow back (`back`) or a check (`done`), so a message
 *           never carries a typed ←, → or ✓.
 * Does NOT: draw the link or button around it, or a line under the words (the
 *           caller's class does), or speak: the symbol is hidden from screen
 *           readers, which read a typed arrow aloud.
 * Related:  components/ui/BackLink.jsx (a whole «back to X» link) ·
 *           __tests__/TypedMarks.test.jsx (no typed mark in the messages).
 * History:  MEH-4467, Sapir 30/12/2026: symbols that could be written better.
 */
import { ArrowLeft, ArrowRight, Check } from "@phosphor-icons/react";

// Inline, not flex: the words wrap as they did and keep the caller's underline.
const MARK = "inline-block shrink-0 align-[-0.125em]";
const NBSP = "\u00a0"; // the symbol never starts a line of its own

/** @param {{ mark: "next" | "back" | "done", children: import("react").ReactNode }} props */
export default function MarkedText({ mark, children }) {
  if (mark === "next") {
    return <>{children}{NBSP}<ArrowLeft size={14} weight="bold" aria-hidden="true" data-testid="mark-next" className={`${MARK} ltr:rotate-180`} /></>;
  }
  if (mark === "back") {
    return <><ArrowRight size={14} weight="bold" aria-hidden="true" data-testid="mark-back" className={`${MARK} ltr:rotate-180`} />{NBSP}{children}</>;
  }
  return <><Check size={14} weight="bold" aria-hidden="true" data-testid="mark-done" className={MARK} />{NBSP}{children}</>;
}
