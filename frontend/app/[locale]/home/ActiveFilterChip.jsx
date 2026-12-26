// @ts-check
"use client";

import { MapPin } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import AppliedFilterPill from "@/components/AppliedFilterPill";
import { useCityLabel } from "@/lib/place-names-context";

/**
 * ActiveFilterChip — dismissible location-filter chip shown above the
 * producers grid (MEH-1269). Makes the previously-invisible "קרוב אליי"
 * filter state visible and reversible.
 *
 * LOCATION-ONLY since MEH-2186. Renders at most one chip (geo and city are
 * mutually exclusive location modes in useHomePage):
 *   - geoActive           → "עסקים ליד המיקום שלך ✕"
 *   - cityActive (string) → "עסקים באזור {city} ✕"
 * Clicking the chip fires onClear, which drops the active location filter and
 * reloads the grid. Self-hides when neither filter is active.
 *
 * MEH-2186 — the DAY slot is gone from here: one axis per chip. The date has
 * its own field and its own ✕ (components/OrderDateRow.jsx, «מתי?», MEH-4074),
 * so this chip clears the location only.
 *
 * ADR-024: functional UI copy → ungendered. Tokens only (bg-green-50 /
 * text-primary), Phosphor icons, RTL logical props (ps-/pe-).
 *
 * Does NOT: own filter state or fetching (useHomePage) — purely presentational.
 */
export function ActiveFilterChip({ geoActive, cityActive, cityIntent = "delivery", onClear }) {
  const t = useTranslations();
  const cityLabel = useCityLabel();
  if (!geoActive && !cityActive) return null;

  const label = geoActive
    ? t("home.producers.geo_chip")
    // 15/12: «משלוח ל{city}» only for a delivery city. A pickup-near city
    // (city_intent=nearby, e.g. «איסוף עצמי בלבד») is a place, not a promise
    // of delivery: «עסקים באזור {city}», the chip's earlier wording.
    : t(cityIntent === "nearby" ? "home.producers.city_chip_nearby" : "home.producers.city_chip", { city: cityLabel(cityActive) });

  // MEH-2186: no longer varies. It used to append the full day set because the
  // visible label could drop day names; with the days gone there is nothing
  // for it to compensate for, so one string covers both forms.
  const ariaLabel = t("home.producers.clear_location_filter");

  return <AppliedFilterPill label={label} onRemove={onClear} accessibleLabel={ariaLabel}
    testId="location-filter-chip" leading={<MapPin size={14} weight="bold" aria-hidden="true" className="shrink-0" />} />;
}
