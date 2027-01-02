/**
 * Purpose: Full-screen-on-phone search sheet opened from the site header.
 * Reuses HeroSearch for autocomplete; see MEH-3080.
 */
// @ts-check
"use client";

import { PHONE_SHEET_TOP } from "@/components/ui/phone-sheet";
import { FLOATING_PANEL_MD } from "@/components/ui/floating-panel";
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
import { surfaceLook } from "@/components/ui/surface-look";
import useBackCloses from "@/lib/use-back-closes";
import { useCityLabel } from "@/lib/place-names-context";
import { useRouter } from "@/i18n/navigation";

// `close`: level with the field. A page's own search has one line of label above it.
const SHELL_BUSINESS = { panel: `max-h-dvh pb-3 ${PHONE_SHEET_TOP}`, row: "", field: "relative", role: undefined, close: "mt-[1.625rem]" };
const SHELL_SITE = { panel: "h-dvh", row: "relative md:static", field: "md:relative", role: "search", close: "mt-1.5" };

/** Has the visitor narrowed the home page? @param {any} homeScope */
const narrowsHome = (homeScope) =>
  Boolean(homeScope && (homeScope.city || homeScope.delivery || homeScope.categoryIds.length || Object.keys(homeScope.chips).length));

/**
 * Where a search goes from this page, keeping what was already chosen on it.
 * @param {{ search: URLSearchParams, fromProducers: boolean, mapScope: any, homeScope: any }} from
 * @returns {((query: string) => string) | undefined} undefined = the plain results page
 */
function resultsHrefFor({ search, fromProducers, mapScope, homeScope }) {
  if (fromProducers) {
    return (query) => {
      const params = new URLSearchParams(search);
      params.delete("focus");
      params.delete("page");
      if (query) params.set("q", query);
      else params.delete("q");
      return params.size ? `/producers?${params}` : "/producers";
    };
  }
  if (mapScope) return (query) => discoveryListHref({ ...mapScope, text: query }, chipsFromQuery(search, Object.keys(FILTER_AXES)));
  if (narrowsHome(homeScope)) return (query) => scopedHomeSearchHref(query, homeScope);
  return undefined;
}

/**
 * On the list itself, until the list has loaded its own search, a search leads
 * to the same path, which closes nothing: the window stayed over the results.
 * @param {false | ((query: string) => string) | undefined} hrefFor @param {{ push: (href: string) => void }} router @param {() => void} close
 */
function earlyListSearch(hrefFor, router, close) {
  return hrefFor ? (/** @type {string} */ query) => { router.push(hrefFor(query)); close(); } : undefined;
}

/**
 * The line that names the town and days the search is limited to, or null.
 * @param {{ mapScope: any, homeScope: any }} scopes @param {any} t @param {(city: string) => string} cityLabel
 */
function scopeLabelFor({ mapScope, homeScope }, t, cityLabel) {
  const scope = homeScope ?? mapScope;
  if (scope?.city) {
    const town = cityLabel(scope.city);
    const place = scope.intent === "nearby" ? town : t("home.search.delivery_scope", { city: town });
    return place + (scope.days.length ? ` · ${scope.days.join(" · ")}` : "");
  }
  return homeScope?.delivery ? t("home.producers.delivery_any_destination") : null;
}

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
 * @param {{ open: boolean, onClose: () => void, fromHome?: boolean, fromMap?: boolean, fromProducers?: boolean, initialQuery?: string, scopeSearchLabel?: string, ownerTools?: boolean, onDraftChange?: (query: string) => void, onSearch?: (query: string) => void, scopedSearch?: (actions: { close: () => void, searchSite: (query: string) => void }) => import("react").ReactNode, onAskAssistant?: (from: "search" | "no_results", ask?: string) => void }} props
 */
export default function HeaderSearchSheet({ open, onClose, fromHome = false, fromMap = false, fromProducers = false, initialQuery, scopeSearchLabel, ownerTools = false, onDraftChange, onSearch, scopedSearch, onAskAssistant }) {
  const t = useTranslations();
  const cityLabel = useCityLabel();
  const router = useRouter();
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
  const urlQuery = (fromMap || fromProducers) ? readDiscoveryScope(search).text : undefined;
  const resultsHref = resultsHrefFor({ search, fromProducers, mapScope, homeScope });
  const scopeLabel = scopeLabelFor({ mapScope, homeScope }, t, cityLabel);
  const shell = businessMode ? SHELL_BUSINESS : SHELL_SITE;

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
        className={`overflow-y-auto overscroll-contain w-full bg-background px-4 pt-[max(1rem,env(safe-area-inset-top))] md:h-auto md:overflow-visible md:max-w-xl md:mx-auto md:mt-20 md:p-4 ${FLOATING_PANEL_MD} ${shell.panel}`}
      >
        {/* MEH-1812: /en visitors learn before typing that listings are Hebrew.
            Above the field: the suggestions open with it and cover what is below.
            Not over the owner's tools (ownerTools): nothing there is a listing. */}
        {(!businessMode || (scopeSearchLabel && !ownerTools)) && <EnSearchNotice className="mb-2 px-2 text-fg-muted" />}
        <div className={`flex items-start gap-2 ${shell.row}`}>
          <div className={`${shell.field} flex-1 min-w-0`} role={shell.role}>
            {businessMode ? scopedSearch?.({ close: onClose, searchSite: setSiteQuery }) : (
              <HeroSearch
                placeholder={t("home.search.placeholder")}
                placeholders={placeholders}
                srLabel={t("home.search.sr_label")}
                // One outline, on the whole field: a ring on the input alone drew
                // a second frame inside this one (MEH-4821).
                className={`${surfaceLook("white", "round")} w-full px-1.5 py-1.5 focus-within:border-primary focus-within:ring-1 focus-within:ring-primary`}
                takeFocus
                showEmptyGuide
                fillScreen
                initialValue={siteQuery ?? initialQuery ?? urlQuery}
                onDraftChange={onDraftChange}
                onSearch={onSearch ?? earlyListSearch(fromProducers && resultsHref, router, onClose)}
                resultsHref={resultsHref}
                // The sheet closes first, so its focus trap has let go when
                // the chat takes the focus.
                onAskAssistant={onAskAssistant ? (from, ask) => {
                  onClose();
                  requestAnimationFrame(() => onAskAssistant(from, ask));
                } : undefined}
              />
            )}
          </div>
          <Pressable onClick={onClose}
            className={`${shell.close} shrink-0 flex items-center justify-center min-h-touch min-w-touch rounded-full focus-ring text-primary font-medium md:text-fg-muted md:hover:bg-primary/5`}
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
          className="min-h-touch text-sm text-primary text-link" data-testid="header-search-business-again">
          {scopeSearchLabel ?? t("chat.business.find_label")}
        </Pressable>}
        {scopeLabel && <p className="mt-2 text-sm text-fg-muted" data-testid="header-search-delivery-scope">{scopeLabel}</p>}
      </div>
    </div>,
    document.body
  );
}
