// @ts-check
"use client";
/**
 * useBadgeCopy — the one reader of a badge's words (MEH-2740, MEH-1687 phase 7b).
 *
 * lib/badges.js decides WHICH badges a producer earns; the words for each live
 * in messages/{he,en}.json under `badges.<key>.label` / `badges.<key>.tooltip`,
 * so the English site no longer shows Hebrew pills. Every surface that renders
 * a badge passes it through the returned function, which adds `label` and
 * `tooltip` to a copy of the entry — the shape the renderers already read.
 */
import { useCallback } from "react";
import { useTranslations } from "next-intl";

/** next-intl's `t.has` (use-intl 4); a key-echo test mock has none → false. */
export function hasKey(t, key) {
  return typeof t?.has === "function" && t.has(key);
}

export function useBadgeCopy() {
  const t = useTranslations("badges");
  // Stable per locale, so it is safe in a dependency array.
  return useCallback(
    (badge) =>
      badge
        ? {
            ...badge,
            label: t(`${badge.key}.label`),
            tooltip: t(`${badge.key}.tooltip`),
            // MEH-4339: a label too long for one line on a phone card has a
            // `badges.<key>.short_label`; the card shows that, the business
            // page and the tap note keep the full label. BadgeCardLabelFit
            // .test.js holds every card label to the width budget.
            ...(hasKey(t, `${badge.key}.short_label`) ? { cardLabel: t(`${badge.key}.short_label`) } : {}),
          }
        : badge,
    [t],
  );
}
