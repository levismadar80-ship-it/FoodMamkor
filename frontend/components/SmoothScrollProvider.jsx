// @ts-check
"use client";

import { useEffect } from "react";
// MEH-2714: route-memory lives here because this provider is mounted once in
// the root layout: the import installs its popstate listener on every page, and
// useTrackRouteLeaves marks a route as visited only when the reader leaves it.
import { useTrackRouteLeaves } from "@/lib/route-memory";
import { trackHomeMapHistory } from "@/lib/home-return-position";
import { restoreScrollTo } from "@/lib/restore-scroll";

/** More than the pixel a browser may round a scroll position by. */
const MOVED_PX = 2;

/**
 * Is a wheel glide running while the page is no longer where the glide left it?
 * Then the router, a restored position or a button moved it, and the glide has
 * to end there. Lenis carried on to its old target instead: a business opened
 * while the wheel was gliding opened at the bottom of its page.
 * @param {import("lenis").default} lenis
 */
const movedByOthers = (lenis) =>
  lenis.isScrolling === "smooth" && Math.abs(window.scrollY - lenis.animatedScroll) > MOVED_PX;

/**
 * SmoothScrollProvider (docs/archive/WORLD_CLASS_V2.md #1)
 *
 * Wraps the app with Lenis smooth-scroll. Mounted once in layout.js so
 * every page benefits without each page having to opt in.
 *
 * Respects `prefers-reduced-motion`: if the user has it enabled, we do
 * NOT init Lenis and the browser's native scrolling stays untouched.
 * Accessibility > aesthetics.
 *
 * MEH-1831: skipped on touch pointers too. Lenis's only smoothing input here
 * is `smoothWheel`, which a touch device never produces — so on phones the rAF
 * loop below ran on every frame, for the lifetime of every page, to smooth an
 * event that never arrives. Native momentum scrolling is unaffected either way;
 * the loop was pure main-thread and battery cost for a mobile-first audience.
 */
export default function SmoothScrollProvider({ children }) {
  useTrackRouteLeaves();
  useEffect(() => trackHomeMapHistory(y => restoreScrollTo("home", y)), []);
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    if (window.matchMedia?.("(pointer: coarse)").matches) return;

    // MEH-4467: loaded only here, after the guards: phones and reduced-motion
    // readers never download the library.
    let cancelled = false;
    let rafId;
    /** @type {import("lenis").default | undefined} */
    let lenis;
    // A click also ends the glide, before its handler runs: a smooth scroll the
    // handler starts («back to top», a section tab) moves a pixel or so in its
    // first frame, and a running glide cancelled it there.
    const endGlide = () => { if (lenis?.isScrolling === "smooth") lenis.reset(); };
    window.addEventListener("click", endGlide, { capture: true });
    import("lenis").then(({ default: Lenis }) => {
      if (cancelled) return;
      lenis = new Lenis({
        duration: 1.2,
        easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
        smoothWheel: true,
        // Without it the wheel over an open panel («סינון», the chat, a
        // dropdown) scrolled the page behind and the panel's last rows could
        // not be reached with a mouse (measured 22/12 at 1280x900).
        allowNestedScroll: true,
      });
      const raf = (/** @type {number} */ time) => {
        if (lenis && movedByOthers(lenis)) lenis.reset();
        lenis?.raf(time);
        rafId = requestAnimationFrame(raf);
      };
      rafId = requestAnimationFrame(raf);
    }).catch(() => {
      // A chunk that failed to load (offline, a deploy in between) leaves the
      // page on native scrolling, which is what touch devices get anyway.
    });

    return () => {
      cancelled = true;
      window.removeEventListener("click", endGlide, { capture: true });
      if (rafId !== undefined) cancelAnimationFrame(rafId);
      lenis?.destroy();
    };
  }, []);

  return children;
}
