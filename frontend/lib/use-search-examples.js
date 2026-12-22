// @ts-check
"use client";

/**
 * Purpose: The rotating example queries in the home search field.
 */
import { useEffect, useMemo, useState } from "react";

/** One set of examples for the landing button and the existing search sheet. */
export function useSearchExamples(t) {
  return useMemo(() => [
    t("home.search.placeholders.q1"),
    t("home.search.placeholders.q2"),
    t("home.search.placeholders.q3"),
    t("home.search.placeholders.q4"),
  ], [t]);
}

/** The original search cadence; pause in a focused/filled field and respect reduced motion. */
export function useRotatingSearchExample(examples, { paused = false, fallback = "" } = {}) {
  const [index, setIndex] = useState(0);
  const size = Array.isArray(examples) ? examples.length : 0;
  useEffect(() => {
    if (paused || size < 2) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (reduced?.matches) return;
    const timer = window.setInterval(() => {
      if (!document.hidden && !reduced?.matches) setIndex((i) => (i + 1) % size);
    }, 3500);
    return () => window.clearInterval(timer);
  }, [paused, size]);
  return size > 0 ? examples[index % size] : fallback;
}
