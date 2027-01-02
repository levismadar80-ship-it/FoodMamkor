// @ts-check
/**
 * Module:   read-all-matches
 * Purpose:  Every business that fits the /producers filters. The server sends
 *           at most CATALOG_PAGE_MAX at a time, so a longer answer is read page
 *           by page; an answer that fits one page is still one request.
 * Touches:  GET /producers.
 * Does NOT: page the unfiltered list (ProducersClient loads it on scroll), or
 *           read the whole catalog for the server (lib/all-producers.js).
 * Related:  lib/catalog-complete.js (is this answer the whole of it).
 * History:  MEH-4467 (creation: a filtered list stopped at 100 businesses).
 */
import api from "@/lib/api";
import { CATALOG_PAGE_MAX, catalogLengthComplete } from "@/lib/catalog-complete";

const MAX_PAGES = 20; // as lib/all-producers.js

/**
 * @param {Record<string, any>} params the filters and the sort
 * @param {() => boolean} isLatest false once the visitor changed the filters: stop reading
 * @returns {Promise<{ items: any[], headers: any }>} `headers` of the first
 *   page. A page that fails fails the whole read: a short list would look full.
 */
export async function readAllMatches(params, isLatest) {
  const first = await api.get("/producers", { params: { ...params, limit: CATALOG_PAGE_MAX, offset: 0 } });
  const items = Array.isArray(first.data) ? [...first.data] : [];
  const total = Number(first.headers?.["x-total-count"]);
  let read = items.length;
  let got = read;
  for (let page = 1; page < MAX_PAGES && got === CATALOG_PAGE_MAX && !catalogLengthComplete(read, total) && isLatest(); page++) {
    const next = await api.get("/producers", { params: { ...params, limit: CATALOG_PAGE_MAX, offset: read } });
    const rows = Array.isArray(next.data) ? next.data : [];
    got = rows.length;
    read += got;
    // By id: a business approved between two pages moves the rows after it.
    const known = new Set(items.map((row) => row.id));
    items.push(...rows.filter((row) => !known.has(row.id)));
  }
  return { items, headers: first.headers };
}
