// @ts-check
"use client";

/**
 * Module:   NavigationProgress
 * Purpose:  A thin bar along the top of the window from the moment a link to
 *           another page is clicked until that page is on screen.
 * Why:      MEH-2109 removed the route loading.js files, so the page itself is
 *           in the server HTML (assistants and readers without JavaScript saw
 *           only the loader). Without a loader, Next keeps the old page on
 *           screen until the new one arrives (a client transition), and a slow
 *           connection would get no sign that the tap worked. A top bar is
 *           what GitHub, YouTube and Medium show in the same case.
 * Does NOT: block or delay navigation; run on a Back/Forward step (the kept
 *           page comes back at once); run on a link that changes only the
 *           query or the hash (the pathname never changes, so nothing ends it).
 * Related:  app/[locale]/layout.js (mounted once) · app/globals.css
 *           (`.nav-progress`, the growth and the reduced-motion form).
 * History:  MEH-2109.
 */
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

// A navigation that never commits (a server error, a cancelled click) must not
// leave the bar on screen.
const GIVE_UP_MS = 10000;

/**
 * Whether a click on this anchor starts a navigation to another page of the
 * site that the App Router will perform.
 * @param {MouseEvent} event
 * @param {HTMLAnchorElement} anchor
 */
function startsPageNavigation(event, anchor) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
  if (anchor.target && anchor.target !== "_self") return false;
  if (anchor.hasAttribute("download")) return false;
  const url = new URL(anchor.href, window.location.href);
  if (url.origin !== window.location.origin) return false;
  return url.pathname !== window.location.pathname;
}

export default function NavigationProgress() {
  const pathname = usePathname();
  // The pathname the click left from. The bar is on while the router still
  // shows it; once the new page commits the pathname differs and it is off.
  const [leftFrom, setLeftFrom] = useState(/** @type {string | null} */ (null));
  const active = leftFrom !== null && leftFrom === pathname;

  useEffect(() => {
    /** @param {MouseEvent} event */
    const onClick = (event) => {
      const target = /** @type {Element | null} */ (event.target);
      const anchor = target?.closest?.("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (startsPageNavigation(event, anchor)) setLeftFrom(window.location.pathname);
    };
    // Capture: a Link's own handler calls preventDefault, so bubbling would
    // see every in-site link as already handled.
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  useEffect(() => {
    if (!active) return undefined;
    const timer = setTimeout(() => setLeftFrom(null), GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, [active]);

  if (!active) return null;
  return <div className="nav-progress fixed top-0 start-0 h-[3px] bg-primary z-nav-progress pointer-events-none" aria-hidden="true" data-testid="nav-progress" />;
}
