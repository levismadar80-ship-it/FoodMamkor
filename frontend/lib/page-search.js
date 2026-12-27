// @ts-check
/**
 * Module:   page-search
 * Purpose:  One search per screen (Sapir 23/12/2026). Pages that show a search
 *           field of their own, made for what is on them. The header leaves
 *           its site search out there, as Airbnb's help center does.
 * Does NOT: cover the pages whose own search sits INSIDE the header's search
 *           (events, group buys, a business page): those stay one field and
 *           change what it searches, see SEARCH_SCOPES in lib/offer-search.js.
 *           Nor a filter over a list already on the page (a long menu, the
 *           orders, the category picker): Wolt keeps both, and they do not
 *           compete. Named in e2e/_screen-checks.mjs LIST_FILTERS.
 * Related:  components/Header.jsx; e2e/_screen-checks.mjs «Search shown twice».
 */

/** Paths without the locale prefix. */
const OWN_SEARCH = new Set([
  "/",
  "/help",
  "/admin/help",
  "/admin/copy",
]);

/** @param {string | null | undefined} pathname */
export const pageHasOwnSearch = (pathname) => OWN_SEARCH.has(pathname ?? "");
