// @ts-check
/**
 * Module:   ssr-entity-fetch
 * Purpose:  The server-side fetch at the top of the four detail pages
 *           (producer, event, experience, group-buy): one request, one
 *           three-way answer, one way of reporting it.
 * Does NOT: decide what a page does with `null` (each page calls notFound()
 *           itself) or build metadata / JSON-LD.
 * Related:  app/[locale]/{producer,events,experiences,group-buys}/[id]/page.js
 *           (callers); __tests__/ssr-metadata-validation.test.js (behaviour,
 *           all four routes); docs/audits/producer-detail-page-validation.md §6.
 * History:  MEH-1885 (inline reporting at four sites); MEH-2101 (the
 *           three-way table); MEH-2552 (422 = missing); MEH-3465 (the four
 *           identical copies became this helper, which retires MEH-1885's
 *           "four call sites, one pattern, inline" guard).
 */
import { cache } from "react";
import * as Sentry from "@sentry/nextjs";
import { API_URL } from "@/lib/env";
import { serverFetch } from "@/lib/server-fetch"; // MEH-977: timeout + transient-retry

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * `null` means ONE thing: the entity does not exist (404, 422 = the backend
 * rejected the id itself, or a word that is another backend route). Every other failure is reported and THROWN, so it
 * reaches app/[locale]/error.js with a 5xx — a 404 would tell Google the page
 * is gone (MEH-2101).
 *
 * The payload is safeParse'd as a probe and reported on a mismatch, but the
 * RAW object is returned: the metadata schemas are minimal by design, and
 * `parsed.data` would strip every field the JSON-LD builders read (MEH-901).
 *
 * @param {{
 *   path: string,
 *   id: string,
 *   route: string,
 *   noun: string,
 *   schema: { safeParse: (data: unknown) => { success: boolean, error?: { issues: unknown } } },
 *   fresh?: boolean,
 * }} opts  fresh (MEH-4467): past the 60 s cache, whose first read after a
 *   quiet month is the old entry; path e.g. "/events"; noun names the entity in the thrown message
 * @returns {Promise<any>}
 */
export function fetchSsrEntity({ path, id, route, noun, schema, fresh = false }) {
  return fetchSsrEntityOnce(path, id, route, noun, schema, fresh);
}

// Vercel React best practices «server-cache-react» (15/12/2026 audit):
// generateMetadata and the page both ask for the same entity in one request.
// serverFetch passes an AbortSignal (its timeout), and Next skips its own
// per-render fetch dedupe whenever a signal is passed
// (next/dist/server/lib/dedupe-fetch.js), so without this the backend was
// called twice per render on a cold cache. React.cache keys on the arguments
// by identity: path/id/route/noun are strings and each schema is a module
// constant, so the two calls share one result. Outside a server render it
// passes straight through.
const fetchSsrEntityOnce = cache(async function fetchSsrEntityOnce(path, id, route, noun, schema, fresh) {
  let res;
  try {
    res = await serverFetch(`${API_URL}${path}/${id}`, fresh ? { cache: "no-store" } : { next: { revalidate: 60 } });
  } catch (err) {
    // Network failure or timeout — not a missing entity. Report, then rethrow.
    Sentry.captureException(err, { extra: { route, id } });
    throw err;
  }

  if (res.status === 404 || res.status === 422) return null;
  // «/events/mine» is the owner's own list: signed out it answers 401, and no
  // public entity does, so the word names nothing here.
  if (res.status === 401 && !UUID.test(id)) return null;

  if (!res.ok) {
    Sentry.captureMessage("SSR fetch failed", {
      level: "error",
      extra: { route, id, status: res.status },
    });
    /** @type {Error & { status?: number, entityId?: string }} */
    const err = new Error(`${noun} lookup failed: ${res.status} ${res.statusText} (id=${id})`);
    // Read by Sentry in app/[locale]/error.js; keeps id+status on the event.
    err.status = res.status;
    err.entityId = id;
    throw err;
  }

  const data = await res.json();
  // «/events/upcoming», «/experiences/count»: the last word is also a backend
  // list or count route, so the answer is a 200 that is no entity. Drawn as one
  // it was a page with an empty heading (11 times in a week, 24/12/2026).
  if (!UUID.test(id) && !data?.id) return null;
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    Sentry.captureMessage("SSR payload failed schema validation", {
      level: "warning",
      extra: { route, id, issues: parsed.error?.issues },
    });
  }
  return data;
});
