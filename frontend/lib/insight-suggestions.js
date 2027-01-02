// @ts-check
/**
 * Module:   insight-suggestions
 * Purpose:  MEH-4614 — «הצעות בשבילכם»: up to three next steps for the owner,
 *           read from the same insights payload the page already shows. Each
 *           rule names one number that triggered it, so the owner sees why.
 * Does NOT: fetch, store a hide (SuggestionsCard does) or count anything; act for the owner (each action is
 *           a link or the page's own share button); or compare the business
 *           with others (Topaz, 11/12: comparison creates competition).
 * Related:  components/producer/SuggestionsCard.jsx (draws them) ·
 *           app/[locale]/producer/dashboard/insights/page.js (passes the
 *           payload) · backend producer_insights / search_terms (the numbers).
 */

export const MAX_SUGGESTIONS = 3;

// Below these the numbers are too small to mean anything.
const MIN_VIEWS_FOR_CONTACT = 30;
const MIN_TERM_SHOWN = 20;
const LOW_CLICK_SHARE = 0.05;
const MIN_AI_SHOWN = 10;
const MIN_VIEWS_FOR_SHARE = 10;
const MIN_CONTACTS_FOR_REVIEWS = 3;

/** @param {unknown} v */
const n = (v) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
/** @param {any} windows */
const month = (windows) => n(windows?.last_30d);

// A hidden suggestion returns once its number doubled: these numbers move a
// little every day, so «any change» would bring it back the next morning.
const RETURNS_AT = 2;
const HIDE_PREFIX = "insight:";

/** The dismissed-hint key (backend/app/services/dismissed_hints.py). @param {Suggestion} s */
export const suggestionHint = (s) => `${HIDE_PREFIX}${s.id}:${s.count}`;

/** @param {string | null | undefined} key */
export const isSuggestionHint = (key) => Boolean(key?.startsWith(HIDE_PREFIX));

/** @param {Suggestion} s @param {string[]} hints */
function isHiddenSuggestion(s, hints) {
  const prefix = `${HIDE_PREFIX}${s.id}:`;
  return hints.some((key) => key.startsWith(prefix) && s.count < Number(key.slice(prefix.length)) * RETURNS_AT);
}

/**
 * @typedef {{ id: string, values: Record<string, string | number>, action: "edit" | "share" | "reviews", count: number }} Suggestion
 *   count: the number that brought it up, kept in the hide's key.
 * @param {any} analytics the GET /producers/me/analytics payload
 * @param {{ canShare?: boolean, hints?: string[] }} [opts] hints: what she hid, so the next suggestion takes its place
 * @returns {Suggestion[]}
 */
export function buildSuggestions(analytics, { canShare = false, hints = [] } = {}) {
  if (!analytics || typeof analytics !== "object") return [];
  const views = month(analytics.profile_views);
  const contacts = month(analytics.whatsapp_clicks) + month(analytics.contact_clicks);
  /** @type {Suggestion[]} */
  const out = [];

  // 1. People come and nobody writes: the contact details are the first suspect.
  if (views >= MIN_VIEWS_FOR_CONTACT && contacts === 0) {
    out.push({ id: "no_contacts", values: { views }, action: "edit", count: views });
  }

  // 2. A search shows the business often, but few open it from the list.
  const terms = Array.isArray(analytics.search_terms?.this_month) ? analytics.search_terms.this_month : [];
  const weak = terms.find(
    (t) => t && !t.rare && n(t.shown) >= MIN_TERM_SHOWN && n(t.clicked) / n(t.shown) < LOW_CLICK_SHARE,
  );
  if (weak) out.push({ id: "search_few_clicks", values: { term: weak.term, shown: n(weak.shown) }, action: "edit", count: n(weak.shown) });

  // 3. AI assistants list the business but never ask for its details.
  const ai = analytics.agent_appearances?.last_30d;
  if (n(ai?.shown) >= MIN_AI_SHOWN && n(ai?.opened) === 0) {
    out.push({ id: "ai_not_opened", values: { shown: n(ai.shown) }, action: "edit", count: n(ai.shown) });
  }

  // 4. Visitors arrive, but none from a link the owner shared.
  const sources = Array.isArray(analytics.traffic_sources?.last_30d) ? analytics.traffic_sources.last_30d : [];
  const shared = sources.filter((s) => s?.key === "share").reduce((sum, s) => sum + n(s.count), 0);
  if (canShare && analytics.traffic_sources && views >= MIN_VIEWS_FOR_SHARE && shared === 0) {
    out.push({ id: "share_link", values: {}, action: "share", count: views });
  }

  // 5. People got in touch, and nobody has left a review yet.
  if (contacts >= MIN_CONTACTS_FOR_REVIEWS && analytics.total_reviews === 0) {
    out.push({ id: "ask_reviews", values: { contacts }, action: "reviews", count: contacts });
  }

  return out.filter((s) => !isHiddenSuggestion(s, hints)).slice(0, MAX_SUGGESTIONS);
}
