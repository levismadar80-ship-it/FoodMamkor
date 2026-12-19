/**
 * Purpose: Full-screen-on-phone search sheet opened from the site header.
 * Reuses HeroSearch for autocomplete; see MEH-3080.
 */
// @ts-check
"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { X } from "@phosphor-icons/react";
import FullScreenSheet from "@/components/ui/FullScreenSheet";
import HeroSearch from "@/components/HeroSearch";
import EnSearchNotice from "@/components/EnSearchNotice";
import IconButton from "@/components/ui/IconButton";
import HomeLocationChip from "@/app/[locale]/home/HomeLocationChip";

/**
 * HeaderSearchSheet — the site's one search, opened from the header (MEH-3080).
 *
 * Module:   HeaderSearchSheet
 * Purpose:  Sapir 11/12 chose search in the header, as Airbnb: the header shows
 *           a search button on every page, and a tap opens this sheet with the
 *           autocomplete field (HeroSearch: recent searches, businesses,
 *           categories, cities) focused. Full screen on a phone, so the iOS
 *           keyboard never pushes a sticky header around; a panel under the
 *           top edge from md up. The home hero no longer has its own field.
 *           Portalled to <body>: the header is sticky + z (its own stacking
 *           context), so a fixed overlay inside it would rank only there
 *           (rtl.md «Modal overlays are portalled», HeaderPointerEvents).
 * Does NOT: route — HeroSearch pushes /producers?q= or a business page; the
 *           Header closes the sheet when the path changes.
 * Related:  components/Header.jsx (opens it), components/HeroSearch.jsx,
 *           hooks/useDialogFocus.js (the modal contract, DialogContractGuard).
 */
/**
 * @param {{ open: boolean, onClose: () => void, location?: import("@/lib/home-location-store").HomeLocation | null }} props
 */
export default function HeaderSearchSheet({ open, onClose, location = null }) {
  const t = useTranslations();
  // Memoised so HeroSearch's placeholder rotation is not re-armed every render.
  const placeholders = useMemo(
    () => [
      t("home.search.placeholders.q1"),
      t("home.search.placeholders.q2"),
      t("home.search.placeholders.q3"),
      t("home.search.placeholders.q4"),
    ],
    [t]
  );
  return (
    <FullScreenSheet
      open={open}
      onClose={onClose}
      label={t("home.hero.search_area_label")}
      testId="header-search-sheet"
      className="md:overflow-visible md:max-w-xl md:p-4"
    >
        {/* Sapir 14/12 (Airbnb): on a phone, «where» comes first, on its own
            line above the field, so the field's dropdown never covers it.
            From md the location stays in the header. DOM order is the order
            on screen at every width (VisualOrderGuard). */}
        {location && (
          <div className="mb-3 md:hidden">
            <HomeLocationChip {...location} look="row" />
          </div>
        )}
        <div className="flex items-center gap-2">
          <div
            role="search"
            className="relative flex-1 min-w-0 bg-surface border border-border shadow-sm rounded-full px-1.5 py-1.5 has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-primary"
          >
            <HeroSearch
              placeholder={t("home.search.placeholder")}
              placeholders={placeholders}
              srLabel={t("home.search.sr_label")}
              className="w-full"
              takeFocus
            />
          </div>
          <IconButton
            onClick={onClose}
            label={t("common.aria.close")}
            className="shrink-0 flex items-center justify-center w-11 h-11 rounded-full focus-ring text-fg-muted hover:bg-primary/5"
            data-testid="header-search-sheet-close"
          >
            <X size={24} weight="regular" aria-hidden="true" />
          </IconButton>
        </div>
        {/* MEH-1812: /en visitors learn before typing that listings are Hebrew. */}
        <EnSearchNotice className="mt-3 px-2 text-fg-muted" />
    </FullScreenSheet>
  );
}
