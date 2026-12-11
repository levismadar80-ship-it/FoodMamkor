// @ts-check
"use client";
/**
 * Module:   use-hero-search-in-view
 * Purpose:  On the home page, says whether the hero's search field is on
 *           screen below the header, so the header's search icon can step
 *           aside while it is (one search box on screen at a time, as on
 *           Airbnb and Booking, whose header search appears only once the
 *           hero search scrolls away).
 * Does NOT: run off the home page (returns false there), or move anything.
 *           Starts as `isHomepage` so the first frame of home already has one
 *           search box; the header keeps the icon's space, so nothing shifts.
 * History:  Sapir 11/12 (thread «לאחד את שתי שורות הקטגוריות»): two search
 *           boxes stacked at the top of home on a phone.
 */
import { useEffect, useState } from "react";

const HERO_SEARCH = '[data-testid="hero-search"]';

/**
 * @param {boolean} isHomepage
 * @returns {boolean}
 */
export function useHeroSearchInView(isHomepage) {
  // The observer answers once as soon as it observes, so a value left from an
  // earlier visit to home is corrected on the first frame it can be.
  const [inView, setInView] = useState(true);
  useEffect(() => {
    if (!isHomepage || typeof IntersectionObserver === "undefined") return undefined;
    const el = document.querySelector(HERO_SEARCH);
    if (!el) return undefined;
    const chromeTop =
      parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--chrome-top")) || 0;
    const io = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), {
      rootMargin: `-${chromeTop}px 0px 0px 0px`,
    });
    io.observe(el);
    return () => io.disconnect();
  }, [isHomepage]);
  return isHomepage && inView;
}
