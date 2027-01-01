// @ts-check
"use client";
/**
 * Module:   LandingCityButton
 * Purpose:  Hands the header's one city button to a category or region page:
 *           it shows the region the page stands for, and a picked city opens
 *           the business list with that city (and the page's category).
 * Touches:  the shared header toolbar (lib/mobile-discovery-toolbar.ts).
 * Does NOT: filter anything here; /producers owns the city filter.
 * Related:  lib/header-parts.js (which paths keep the button's place).
 * History:  MEH-4821 (Sapir 31/12/2026: a row of regions would clash with the
 *           city the site already lets you pick).
 */
import { useState } from "react";
import { useTranslations } from "next-intl";
import { usePathname, useRouter } from "@/i18n/navigation";
import LocationModal from "@/components/LocationModalLazy";
import { openFiltersOnArrival, useMobileDiscoveryToolbar } from "@/lib/mobile-discovery-toolbar";

/** @param {{ regionName?: string, categoryId?: string | number, withoutRegion?: string, filterQuery?: string }} props
 *   `filterQuery`: this page's choice in /producers' own address; «סינון» opens that list's panel.
  */
export default function LandingCityButton({ regionName, categoryId, withoutRegion, filterQuery }) {
  const router = useRouter();
  const t = useTranslations("producers");
  const [open, setOpen] = useState(false);
  const filters = () => {
    openFiltersOnArrival("/producers");
    router.push(filterQuery ? `/producers?${filterQuery}` : "/producers");
  };
  useMobileDiscoveryToolbar({ route: usePathname(), locationLabel: regionName, filterLabel: t("filters.filter_label"), onLocation: () => setOpen(true), onOpen: filterQuery !== undefined ? filters : undefined });
  // "nearby": what the same button writes on /producers itself (handleCitySelected).
  /** @param {string} city */
  const pick = (city) => {
    const query = new URLSearchParams({ city, city_intent: "nearby", ...(categoryId ? { category: String(categoryId) } : {}), ...Object.fromEntries(new URLSearchParams(filterQuery)) });
    router.push(`/producers?${query}`);
  };
  return (
    <LocationModal
      open={open}
      onClose={() => setOpen(false)}
      onSelectCity={pick}
      savedCity=""
      onClearLocation={withoutRegion ? () => router.push(withoutRegion) : undefined}
    />
  );
}
