/**
 * Purpose: Full-screen-on-phone search sheet opened from the site header.
 * Reuses HeroSearch for autocomplete; see MEH-3080.
 */
// @ts-check
"use client";

import { acquireScrollLock } from "@/lib/scroll-lock";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { X } from "@phosphor-icons/react";
import useDialogFocus, { useDialogEscape } from "@/hooks/useDialogFocus";
import { chipsFromQuery, discoveryListHref, readDiscoveryScope, readHomeSearchScope, scopedHomeSearchHref } from "@/lib/filter-url";
import { FILTER_AXES } from "@/lib/filter-taxonomy";
import { useSearchExamples } from "@/lib/use-search-examples";
import HeroSearch from "@/components/HeroSearch";
import EnSearchNotice from "@/components/EnSearchNotice";
import Pressable from "@/components/ui/Pressable";
import useBackCloses from "@/lib/use-back-closes";
import { useCityLabel } from "@/lib/place-names-context";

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
 * @param {{ open: boolean, onClose: () => void, fromHome?: boolean, fromMap?: boolean, fromProducers?: boolean, initialQuery?: string, scopeSearchLabel?: string, onDraftChange?: (query: string) => void, onSearch?: (query: string) => void, scopedSearch?: (actions: { close: () => void, searchSite: (query: string) => void }) => import("react").ReactNode, onAskAssistant?: (from: "search" | "no_results") => void }} props
 */
export default function HeaderSearchSheet({ open, onClose, fromHome = false, fromMap = false, fromProducers = false, initialQuery, scopeSearchLabel, onDraftChange, onSearch, scopedSearch, onAskAssistant }) {
  const t = useTranslations();
  const cityLabel = useCityLabel();
  const [siteQuery, setSiteQuery] = useState(/** @type {string | null} */ (null));
  const businessMode = Boolean(scopedSearch && siteQuery === null);
  const ref = useRef(null);
  useDialogFocus(ref, open);
  useDialogEscape(open, onClose);
  useBackCloses(open, onClose); // the phone's Back closes the search (Sapir 22/12)
  // The page behind a modal does not scroll (same as ui/Dialog.jsx).
  useEffect(() => {
    if (!open) return undefined;
    return acquireScrollLock(document.body);
  }, [open]);
  const placeholders = useSearchExamples(t);
  if (!open) return null;
  const search = new URLSearchParams(window.location.search);
  const mapScope = fromMap ? readDiscoveryScope(search, { nearby: true }) : null;
  const homeScope = fromHome ? readHomeSearchScope(search) : null;
  const scope = homeScope ?? mapScope;
  const urlQuery = (fromMap || fromProducers) ? readDiscoveryScope(search).text : undefined;
  const resultsHref = fromProducers ? (query) => {
    const params = new URLSearchParams(search);
    params.delete("focus");
    params.delete("page");
    if (query) params.set("q", query);
    else params.delete("q");
    return params.size ? `/producers?${params}` : "/producers";
  } : mapScope
    ? (query) => discoveryListHref({ ...mapScope, text: query }, chipsFromQuery(search, Object.keys(FILTER_AXES)))
    : homeScope && (homeScope.city || homeScope.delivery || homeScope.categoryIds.length || Object.keys(homeScope.chips).length)
      ? (query) => scopedHomeSearchHref(query, homeScope)
      : undefined;
  const scopeLabel = scope?.city
    ? (scope.intent === "nearby" ? cityLabel(scope.city) : t("home.search.delivery_scope", { city: cityLabel(scope.city) })) + (scope.days.length ? ` · ${scope.days.join(" · ")}` : "")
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
        aria-label={businessMode ? scopeSearchLabel ?? t("chat.business.find_label") : t("home.hero.search_area_label")}
        data-testid="header-search-sheet"
        className={`overflow-y-auto overscroll-contain w-full bg-background px-4 pt-[max(1rem,env(safe-area-inset-top))] md:h-auto md:overflow-visible md:max-w-xl md:mx-auto md:mt-20 md:rounded-xl md:bg-surface md:p-4 md:shadow-xl ${businessMode ? "max-h-dvh rounded-b-xl pb-3 shadow-xl" : "h-dvh"}`}
      >
        {/* MEH-1812: /en visitors learn before typing that listings are Hebrew.
            Above the field: the suggestions open with it and cover what is below. */}
        {(!businessMode || scopeSearchLabel) && <EnSearchNotice className="mb-2 px-2 text-fg-muted" />}
        <div className={`flex items-start gap-2 ${businessMode ? "" : "relative md:static"}`}>
          <div className={`${businessMode ? "relative" : "md:relative"} flex-1 min-w-0`} role={businessMode ? undefined : "search"}>
            {businessMode ? scopedSearch?.({ close: onClose, searchSite: setSiteQuery }) : (
              <HeroSearch
                placeholder={t("home.search.placeholder")}
                placeholders={placeholders}
                srLabel={t("home.search.sr_label")}
                // One outline, on the whole field: a ring on the input alone drew
                // a second frame inside this one (MEH-4821).
                className="w-full bg-surface border border-border shadow-sm rounded-full px-1.5 py-1.5 focus-within:border-primary focus-within:ring-1 focus-within:ring-primary"
                takeFocus
                showEmptyGuide
                fillScreen
                initialValue={siteQuery ?? initialQuery ?? urlQuery}
                onDraftChange={onDraftChange}
                onSearch={onSearch}
                resultsHref={resultsHref}
                // The sheet closes first, so its focus trap has let go when
                // the chat takes the focus.
                onAskAssistant={onAskAssistant ? (from) => {
                  onClose();
                  requestAnimationFrame(() => onAskAssistant(from));
                } : undefined}
              />
            )}
          </div>
          <Pressable onClick={onClose}
            className="mt-1.5 shrink-0 flex items-center justify-center min-h-touch min-w-touch rounded-full focus-ring text-primary font-medium md:text-fg-muted md:hover:bg-primary/5"
            data-testid="header-search-sheet-close">
            {/* On a phone the word: beside a field an X reads as «clear». */}
            <span className="md:hidden">{t("sweep_tail.event_new.cancel")}</span>
            <span className="hidden md:block">
              <X size={24} weight="regular" aria-hidden="true" />
              <span className="sr-only">{t("common.aria.close")}</span>
            </span>
          </Pressable>
        </div>
        {!businessMode && scopedSearch && <Pressable type="button" onClick={() => {
          setSiteQuery(null);
          requestAnimationFrame(() => ref.current?.querySelector("[data-autofocus]")?.focus());
        }}
          className="min-h-touch text-sm text-primary underline underline-offset-4" data-testid="header-search-business-again">
          {scopeSearchLabel ?? t("chat.business.find_label")}
        </Pressable>}
        {scopeLabel && <p className="mt-2 text-sm text-fg-muted" data-testid="header-search-delivery-scope">{scopeLabel}</p>}
      </div>
    </div>,
    document.body
  );
}
