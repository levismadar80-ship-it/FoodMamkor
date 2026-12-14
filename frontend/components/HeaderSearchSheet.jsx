/**
 * Purpose: Full-screen-on-phone search sheet opened from the site header.
 * Reuses HeroSearch for autocomplete; see MEH-3080.
 */
// @ts-check
"use client";

import { useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { X } from "@phosphor-icons/react";
import useDialogFocus, { useDialogEscape } from "@/hooks/useDialogFocus";
import { chipsFromQuery, discoveryListHref, readDiscoveryScope, readHomeSearchScope, scopedHomeSearchHref } from "@/lib/filter-url";
import { FILTER_AXES } from "@/lib/filter-taxonomy";
import HeroSearch from "@/components/HeroSearch";
import EnSearchNotice from "@/components/EnSearchNotice";
import IconButton from "@/components/ui/IconButton";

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
 *
 * @param {{ open: boolean, onClose: () => void, fromHome?: boolean, fromMap?: boolean, fromProducers?: boolean, initialQuery?: string, onSearch?: (query: string) => void }} props
 */
export default function HeaderSearchSheet({ open, onClose, fromHome = false, fromMap = false, fromProducers = false, initialQuery, onSearch }) {
  const t = useTranslations();
  const ref = useRef(null);
  useDialogFocus(ref, open);
  useDialogEscape(open, onClose);
  // The page behind a modal does not scroll (same as ui/Dialog.jsx).
  useEffect(() => {
    if (!open) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);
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
  if (!open) return null;
  const search = new URLSearchParams(window.location.search);
  const mapScope = fromMap ? readDiscoveryScope(search, { nearby: true }) : null;
  const homeScope = fromHome ? readHomeSearchScope(search) : null;
  const compatibleMapScope = mapScope && mapScope.intent !== "nearby" ? mapScope : null;
  const scope = homeScope ?? compatibleMapScope;
  const resultsHref = fromProducers ? (query) => {
    const params = new URLSearchParams(search);
    params.delete("focus");
    if (query) params.set("q", query);
    else params.delete("q");
    return params.size ? `/producers?${params}` : "/producers";
  } : compatibleMapScope
    ? (query) => discoveryListHref({ ...compatibleMapScope, text: query }, chipsFromQuery(search, Object.keys(FILTER_AXES)))
    : homeScope && (homeScope.city || homeScope.delivery || homeScope.categoryIds.length || Object.keys(homeScope.chips).length)
      ? (query) => scopedHomeSearchHref(query, homeScope)
      : undefined;
  const scopeLabel = scope?.city
    ? t("home.search.delivery_scope", { city: scope.city }) + (scope.days.length ? ` · ${scope.days.join(" · ")}` : "")
    : homeScope?.delivery ? t("home.producers.delivery_any_destination") : null;

  return createPortal(
    <div
      role="presentation"
      className="fixed inset-0 z-modal md:bg-black/40"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={t("home.hero.search_area_label")}
        data-testid="header-search-sheet"
        className="h-dvh overflow-y-auto overscroll-contain w-full bg-background px-4 pt-[max(1rem,env(safe-area-inset-top))] md:h-auto md:overflow-visible md:max-w-xl md:mx-auto md:mt-20 md:rounded-xl md:bg-surface md:p-4 md:shadow-xl"
      >
        <div role="search" className="flex items-start gap-2">
          <div className="relative flex-1 min-w-0">
            <HeroSearch
              placeholder={t("home.search.placeholder")}
              placeholders={placeholders}
              srLabel={t("home.search.sr_label")}
              className="w-full bg-surface border border-border shadow-sm rounded-full px-1.5 py-1.5"
              takeFocus
              showEmptyGuide
              initialValue={initialQuery}
              onSearch={onSearch}
              resultsHref={resultsHref}
            />
          </div>
          <IconButton
            onClick={onClose}
            label={t("common.aria.close")}
            className="mt-1 shrink-0 flex items-center justify-center w-11 h-11 rounded-full focus-ring text-fg-muted hover:bg-primary/5"
            data-testid="header-search-sheet-close"
          >
            <X size={24} weight="regular" aria-hidden="true" />
          </IconButton>
        </div>
        {scopeLabel && <p className="mt-2 text-sm text-fg-muted" data-testid="header-search-delivery-scope">{scopeLabel}</p>}
        {/* MEH-1812: /en visitors learn before typing that listings are Hebrew. */}
        <EnSearchNotice className="mt-3 px-2 text-fg-muted" />
      </div>
    </div>,
    document.body
  );
}
