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
import { formatDate } from "@/lib/format-date";
import { isKashrutCurrent } from "@/lib/badges";
import { knownLocale } from "@/i18n/languages";

/** next-intl's `t.has` (use-intl 4); a key-echo test mock has none → false. */
export function hasKey(t, key) {
  return typeof t?.has === "function" && t.has(key);
}

export function useBadgeCopy() {
  const t = useTranslations("badges");
  // Stable per locale, so it is safe in a dependency array.
  // `opts.producer` is optional; `.map(withCopy)` passes an index there,
  // which has no `.producer`, so the plain path stays unchanged.
  return useCallback(
    (badge, opts) =>
      badge
        ? {
            ...badge,
            label: t(`${badge.key}.label`),
            tooltip: datedTooltip(t, badge, opts?.producer, opts?.now) ?? t(`${badge.key}.tooltip`),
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

/**
 * MEH-4459 (Sapir 08/12): the kosher badge says when our team checked the
 * certificate (`kashrut_verified_at`, stamped by the admin approve flow), so
 * the claim carries its own evidence. Null → the undated tooltip.
 */
// The locale comes from the badges messages (`kosher.date_locale`), not from
// useLocale: this hook renders inside ~25 test files whose next-intl mock has
// no useLocale, and a hook every card calls should not need one.
// `now` comes from the caller's useNow(): calling isKashrutCurrent without
// it reads new Date() during the static render, which makes Next bail out of
// prerendering the page (/about/badges, cacheComponents).
function datedTooltip(t, badge, producer, now) {
  // An expired certificate earns no badge (MEH-1260); never date a lapsed claim.
  if (badge.key !== "kosher" || !producer?.kashrut_verified_at || !now || !isKashrutCurrent(producer, now)) return null;
  const lang = t("kosher.date_locale");
  const date = formatDate(producer.kashrut_verified_at, knownLocale(lang));
  return date ? t("kosher.tooltip_dated", { date }) : null;
}
