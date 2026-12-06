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
            // MEH-4339: a badge whose label is too long for a phone card
            // carries `shortLabel: true` in BADGE_CONFIG and a
            // `badges.<key>.short_label` string; the card shows that, the
            // business page and the tap note keep the full label.
            ...(badge.shortLabel ? { cardLabel: t(`${badge.key}.short_label`) } : {}),
          }
        : badge,
    [t],
  );
}
