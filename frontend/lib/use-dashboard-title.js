// @ts-check
"use client";
/**
 * Module:   use-dashboard-title
 * Purpose:  give every signed-in work screen (the owner dashboard, /admin) its
 *           own <title> (WCAG 2.4.2): «<screen name> | <brand>». These are
 *           client pages with no metadata of their own, so every screen used
 *           to carry the generic site title and a screen reader, or a row of
 *           browser tabs, could not tell them apart.
 * Does NOT: decide which tab is active (DashboardLayoutClient's isActive,
 *           AdminLayoutClient's isActive).
 * History:  MEH-3191 (creation) · MEH-3964 (a «(N) » prefix while N orders
 *           wait for an answer, on every dashboard screen, as Gmail counts
 *           unread mail) · MEH-4467 (a screen opened from a tab is named by its
 *           own h1: the nine tools were all «כלים», and /admin had no titles).
 */
import { useEffect } from "react";
import { BRAND_NAME, BRAND_NAME_LATIN } from "@/lib/constants";

/**
 * @param {string | null | undefined} label  the active tab's visible label
 * @param {string} locale
 * @param {number} [pending]  orders waiting for an answer (MEH-3964)
 * @returns {string | null}  null when there is no label (keep the page's title)
 */
export function dashboardTitle(label, locale, pending = 0) {
  if (!label) return null;
  const count = pending > 0 ? `(${pending}) ` : "";
  return `${count}${label} | ${locale === "en" ? BRAND_NAME_LATIN : BRAND_NAME}`;
}

/**
 * The words of the screen's h1, without a help button that sits inside it.
 * Next keeps the page she left mounted and hidden, so a hidden h1 is skipped.
 *
 * @returns {string | null}
 */
function screenHeading() {
  const heading = [...document.querySelectorAll("main h1")].find(
    (h1) => !h1.closest('[hidden], [style*="display: none"]'),
  );
  if (!heading) return null;
  const copy = /** @type {Element} */ (heading.cloneNode(true));
  for (const control of copy.querySelectorAll('button, [role="button"], [role="tooltip"]')) control.remove();
  return copy.textContent?.replace(/\s+/g, " ").trim() || null;
}

/**
 * @param {string | null | undefined} label
 * @param {string} locale
 * @param {string} pathname  re-run on every navigation
 * @param {number} [pending]  orders waiting for an answer (MEH-3964)
 * @param {boolean} [ownHeading]  this screen is not the tab's own page: name it
 *   by its h1, and by `label` until the h1 is there
 */
export function useDashboardTitle(label, locale, pathname, pending = 0, ownHeading = false) {
  useEffect(() => {
    const previous = document.title;
    let written = /** @type {string | null} */ (null);
    const write = () => {
      const title = dashboardTitle((ownHeading && screenHeading()) || label, locale, pending);
      if (!title) return;
      written = title;
      if (document.title !== title) document.title = title;
    };
    write();
    // The h1 of a client screen arrives after its data, and may change with it.
    const main = ownHeading ? document.querySelector("main") : null;
    const observer = main ? new MutationObserver(write) : null;
    if (main) observer?.observe(main, { childList: true, subtree: true, characterData: true });
    // A screen with no name (or leaving the dashboard) must not keep the last
    // screen's title: restore what was there before this one set it.
    return () => {
      observer?.disconnect();
      if (written && document.title === written) document.title = previous;
    };
  }, [label, locale, pathname, pending, ownHeading]);
}
