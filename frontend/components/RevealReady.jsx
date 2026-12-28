// @ts-check
/**
 * Module:   RevealReady
 * Purpose:  MEH-4135 — tells the <head> reveal gate (lib/reveal-gate-inline.js)
 *           that the app's JS runs, on every page, so the gate keeps
 *           html[data-reveal] and FadeInSection's fade stays on. Without it a
 *           visitor who stayed 4s on a page with no FadeInSection (/login,
 *           /map) lost the fade for the rest of the visit.
 * Does NOT: hide or show anything; the rules are in app/globals.css.
 */
"use client";

import { useEffect } from "react";

export default function RevealReady() {
  useEffect(() => {
    /** @type {any} */ (globalThis).__revealReady = true;
  }, []);
  return null;
}
