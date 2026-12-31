// @ts-check
/**
 * Module:   search-impressions
 * Purpose:  MEH-4613 — tell the server which businesses a site search showed,
 *           so each owner can see «מה חיפשו כשמצאו אתכם». GET /producers is
 *           edge-cached and also fetched by the server render, so it cannot
 *           count; the browser reports what it actually painted, once per
 *           business and term per page load.
 * Does NOT: send anything without a term, send an id twice for the same term,
 *           or wait for an answer (fire and forget, keepalive).
 * Related:  backend routers/producers.py POST /producers/search-impressions ·
 *           backend services/search_terms.py · lib/contact-tracking.js
 *           (searchTermTag, the later steps of the funnel).
 */

import { isCountedVisit } from "@/lib/counted-visit"; // MEH-4467

const BATCH = 60;
/** @type {Map<string, Set<string>>} */
const sent = new Map();

/**
 * @param {string | null | undefined} term the search as typed
 * @param {Array<{ id?: string }>} items the businesses on screen
 */
export function reportSearchImpressions(term, items) {
  const q = typeof term === "string" ? term.replace(/\s+/g, " ").trim() : "";
  // Sent whole or not at all: the server keeps 60 characters, but refuses a
  // phone number or an email anywhere in it. 500 is the most it takes.
  if (q.length < 2 || q.length > 500 || !Array.isArray(items)) return;
  if (!isCountedVisit()) return;
  const key = q.toLowerCase();
  const seen = sent.get(key) ?? new Set();
  sent.set(key, seen);
  const fresh = items.map((p) => p?.id).filter((id) => typeof id === "string" && !seen.has(id));
  for (let i = 0; i < fresh.length; i += BATCH) {
    const ids = fresh.slice(i, i + BATCH);
    ids.forEach((id) => seen.add(id));
    try {
      fetch("/api/producers/search-impressions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ search_term: q, producer_ids: ids }),
        keepalive: true,
      }).catch(() => { /* a lost impression count is not worth a message or a retry; keepalive already tries past unload */ });
    } catch {
      // tracking is best-effort
    }
  }
}

/** Test seam: forget what was sent. */
export function resetSearchImpressions() {
  sent.clear();
}
