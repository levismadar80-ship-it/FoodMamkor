// @ts-check
/**
 * Module:   header-parts
 * Purpose:  what the site's header holds on a path: its search words, and
 *           which of its parts are there.
 * Does NOT: draw anything or keep state (components/Header.jsx).
 * Related:  components/Header.jsx, ./page-search.js, ./offer-search.js.
 * History:  MEH-4847 (creation, inside Header.jsx); MEH-4467 (a file of its own).
 */

import { hasControl, listPageOf } from "@/lib/list-pages";
import { isOwnerDashboardRoute } from "@/lib/bottom-nav-routes";
import { SEARCH_SCOPES } from "@/lib/offer-search";
import { pageHasOwnSearch } from "@/lib/page-search";

/**
 * MEH-4847: the header's search words, out of Header() so the component stays
 * readable (sonarjs/cognitive-complexity). Pure: the same path, page toolbar
 * and translations give the same labels as when this sat inline.
 * @param {string | null} pathname
 * @param {any} mobileToolbar
 * @param {(key: string) => string} t
 * @param {any} user
 */
export function headerSearchLabels(pathname, mobileToolbar, t, user) {
  const fromHome = pathname === "/";
  // What the page's own search covers, from the one list the page reads too.
  // A page that registered without a search of its own (nothing on it yet)
  // gets the whole site's search and its words.
  const offerSearchKey = !mobileToolbar || mobileToolbar.scopedSearch ? SEARCH_SCOPES[pathname]?.label ?? null : null;
  // The owner's words from the first frame, before the dashboard registers its
  // search; order staff and an organizer keep the site's.
  const ownerPending = !mobileToolbar && isOwnerDashboardRoute(pathname) && (!user || (user.role === "producer" && user.producer_kind !== "organizer"));
  const searchLabel = offerSearchKey ? t(`search.offer_scope.${offerSearchKey}`) : mobileToolbar?.searchLabel ?? (ownerPending ? t("search.offer_scope.owner_label") : undefined);
  // The header action stays short while the search sheet names its business scope.
  const committedSearch = pathname === "/producers" || pathname === "/map" ? mobileToolbar?.searchQuery : undefined;
  const searchActionLabel = [searchLabel ?? t("home.search.sr_label"), committedSearch].filter(Boolean).join(" · ");
  // The phone pill shows a short «חיפוש» (the long «חפשו מוצר או בית עסק»
  // was cut to «חפשו מוצר או בי…» at 390px; Amazon «Search Amazon», Wolt
  // «חיפוש באתר»: a placeholder fits its box). The long words stay in its
  // name, which always contains what it shows (WCAG 2.5.3, review 15/12).
  // A scoped page (group buys, bags) says the scope in the name and in the
  // sheet: next to the city and «סינון», even «חיפוש בקבוצות» was cut at 390
  // to «חיפוש בק…» (22/12).
  const visibleSearchLabel = committedSearch || (mobileToolbar?.askBusiness || offerSearchKey ? t("nav.search_label") : searchLabel ?? t("nav.search_label"));
  // The desktop field has room for the full words, so it never takes the
  // phone's short label (Sapir 15/12: a phone-only fix had shortened the
  // desktop field to «חיפוש» on every page). One label per width, so a
  // change to one cannot leak into the other.
  const desktopSearchLabel = committedSearch || searchLabel || t("home.search.sr_label");
  const mobileSearchName = searchActionLabel.includes(visibleSearchLabel) ? searchActionLabel : `${visibleSearchLabel} · ${searchActionLabel}`;
  // A hub's city narrows its offers, not the separate global business search.
  const mobileSearchScope = fromHome || pathname === "/map" || pathname === "/producers" ? mobileToolbar?.scopeLabel : undefined;
  return {
    offerSearchKey,
    searchLabel,
    searchActionLabel,
    visibleSearchLabel,
    desktopSearchLabel,
    mobileSearchName,
    mobileSearchScope,
  };
}

/**
 * What the bar holds on this path.
 * @param {string} pathname @param {ReturnType<typeof import("@/lib/mobile-discovery-toolbar").useHeaderDiscoveryToolbar>} mobileToolbar
 */
export function headerPartsOf(pathname, mobileToolbar) {
  // One search per screen: the page shows its own, so the header has none.
  const ownSearch = pageHasOwnSearch(pathname);
  // The admin panel is a management tool: no shopper search or cart in it.
  const inAdmin = pathname === "/admin" || Boolean(pathname?.startsWith("/admin/"));
  const noShopperSearch = ownSearch || inAdmin;
  // Every discovery page that hands the bar a city action shows the same
  // city button (MEH-3080, 66-discovery-city-parity): events, experiences and
  // group buys too, not only the business lists.
  // Decided by the path, not by the page's registration, so the server HTML
  // already holds the button and the search slot does not shrink when the
  // page hydrates (58 «same search slot», MEH-3080).
  const listPage = listPageOf(pathname);
  const hasDiscoveryArea = (hasControl(listPage, "city") && !listPage?.sometimes?.city) || (pathname === "/rescue" && Boolean(mobileToolbar?.onLocation));
  // Events, experiences and group buys pick a city only (no delivery or
  // pickup), so the button is named the way their desktop row is.
  const locationName = ["/events", "/experiences", "/group-buys"].includes(pathname) ? "home.location.choose_locality" : "home.location.fulfillment_and_area";
  // Route-owned controls reserve their width even before their client lists register.
  const reserveFilter = hasControl(listPage, "filters");
  return { inAdmin, noShopperSearch, hasDiscoveryArea, locationName, reserveFilter };
}

/** A bare "/" pressed outside a field. @param {KeyboardEvent} e */
export function asksForSearch(e) {
  if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return false;
  // Not over another open modal (two focus traps on one page).
  if (document.querySelector('[aria-modal="true"]')) return false;
  const active = document.activeElement;
  if (["input", "textarea", "select"].includes(active?.tagName?.toLowerCase() ?? "")) return false;
  return !(active instanceof HTMLElement && active.isContentEditable);
}
