// @ts-check
"use client";

/**
 * Module:   ui/PillTabs
 * Purpose:  A row of pill tabs inside one page (the selected one filled
 *           green), with the APG tabs keyboard layer: arrows move and select,
 *           Home / End, one tab stop on the selected tab.
 * Does NOT: own the selection, render the panels, or touch the URL. The page
 *           keeps the state; a panel names its tab with `aria-labelledby` set
 *           to `pillTabId(idPrefix, value)` and carries `id={pillPanelId(...)}`.
 * Related:  hooks/useTabsKeyboard.js (the arrows, by the page's direction) ·
 *           app/[locale]/settings/page.jsx · app/[locale]/producer/dashboard/orders/page.js
 * History:  MEH-4375 — lifted from /settings when the orders page became the
 *           second page with the same row (rule of two, MEH-3612).
 */

import { useLayoutEffect, useRef } from "react";
import useTabsKeyboard from "@/hooks/useTabsKeyboard";

/** @param {string} prefix @param {string} value */
export const pillTabId = (prefix, value) => `${prefix}-tab-${value}`;
/** @param {string} prefix @param {string} value */
export const pillPanelId = (prefix, value) => `${prefix}-panel-${value}`;

/**
 * `fit`: five short labels share one row on a phone instead of scrolling; a
 * larger text size still scrolls.
 * @typedef {{ value: string, label: string, icon?: (active: boolean) => import("react").ReactNode }} PillTab
 * @param {{
 *   label: string,
 *   tabs: PillTab[],
 *   value: string,
 *   onChange: (value: string) => void,
 *   idPrefix?: string,
 *   className?: string,
 *   equal?: boolean,
 *   fit?: boolean,
 * }} props
 */
export default function PillTabs({ label, tabs, value, onChange, idPrefix, className = "", equal = false, fit = false }) {
  const size = equal ? "flex-1 basis-0 px-4" : fit ? "flex-auto sm:flex-none px-1.5 sm:px-4" : "flex-none px-4";
  const onKeyDown = useTabsKeyboard(onChange);
  // MEH-4464: on a phone the row scrolls sideways; a tab opened by a link
  // (?tab=) or picked by keyboard could sit outside it. Bring it in, along
  // the row only (scrollBy on the row never moves the page).
  const listRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  useLayoutEffect(() => {
    const list = listRef.current;
    const tab = list?.querySelector('[aria-selected="true"]');
    if (!list || !(tab instanceof HTMLElement)) return;
    const row = list.getBoundingClientRect();
    const box = tab.getBoundingClientRect();
    if (box.left < row.left) list.scrollBy({ left: box.left - row.left - 8 });
    else if (box.right > row.right) list.scrollBy({ left: box.right - row.right + 8 });
  }, [value]);
  return (
    // eslint-disable-next-line jsx-a11y/interactive-supports-focus -- APG tabs: the tablist only routes arrow keys; each tab is its own (roving) tab stop
    <div
      ref={listRef}
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={`flex gap-1 bg-surface border border-border rounded-full p-1 overflow-x-auto ${className}`}
    >
      {tabs.map((tab) => {
        const active = tab.value === value;
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            id={idPrefix ? pillTabId(idPrefix, tab.value) : undefined}
            aria-controls={idPrefix ? pillPanelId(idPrefix, tab.value) : undefined}
            // MEH-2199: data-tab-value is what useTabsKeyboard activates with,
            // and tabIndex is the roving tab stop, one per tablist.
            data-tab-value={tab.value}
            data-testid={idPrefix ? pillTabId(idPrefix, tab.value) : undefined}
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(tab.value)}
            className={`${size} inline-flex items-center justify-center gap-2 min-h-touch md:min-h-0 py-2 rounded-full text-sm font-medium transition whitespace-nowrap focus-ring ${
              active ? "bg-primary text-white" : "text-fg-muted hover:text-text"
            }`}
          >
            {tab.icon?.(active)}
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
