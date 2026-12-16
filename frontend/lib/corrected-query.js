// @ts-check
/**
 * Module:   corrected-query
 * Purpose:  Read which query a GET /producers answer is really for, when the
 *           backend corrected a misspelt word (X-Corrected-Query header).
 * Does NOT: decide anything about the correction (backend search_service).
 * Related:  components/ProducersClient.jsx (the results page note),
 *           backend/app/routers/producers.py (sets the header)
 * History:  MEH-4562 (creation).
 */

/**
 * The query in X-Corrected-Query, decoded (the backend percent-encodes it: a
 * header is Latin-1 and the query is Hebrew); null when absent or unreadable.
 * @param {Record<string, import("axios").AxiosHeaderValue> | import("axios").AxiosResponseHeaders | undefined} headers
 * @returns {string | null}
 */
export function readCorrectedQuery(headers) {
  const raw = headers?.["x-corrected-query"];
  if (typeof raw !== "string" || !raw) return null;
  try {
    return decodeURIComponent(raw) || null;
  } catch {
    return null;
  }
}

/**
 * True when GET /producers found nothing for the words and the rows are a
 * guess by meaning (X-Search-Related: 1, 15/12). The page then says «לא מצאנו»
 * before it shows them, instead of «תוצאות» over unrelated businesses.
 * @param {Record<string, import("axios").AxiosHeaderValue> | import("axios").AxiosResponseHeaders | undefined} headers
 * @returns {boolean}
 */
export function readSearchRelated(headers) {
  return headers?.["x-search-related"] === "1";
}
