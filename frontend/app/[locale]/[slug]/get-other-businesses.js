// @ts-check
/**
 * Module:   get-other-businesses
 * Purpose:  Read the business page's «בתי עסק דומים» and «עוד בתי עסק באזור»
 *           rows on the server, with the page, so the band is in the server
 *           HTML instead of arriving after the paint and pushing the footer
 *           down (MEH-4452: footer y550 → out of view, CLS 0.172 at 4 s on a
 *           desktop scrolled to the end; the same footer move as run
 *           48082549889).
 * Touches:  GET /producers (two public list reads, producers-tagged cache, MEH-4637).
 * Does NOT: decide whether the rows show (OtherBusinesses.jsx owns the
 *           minimums) or read them in the browser (useProducerData does, when
 *           this returns null).
 * Related:  app/[locale]/[slug]/page.js getProducerActivities (same pattern,
 *           MEH-3819) · producer/[id]/hooks/useProducerData.js (the reads this
 *           mirrors, MEH-102 and MEH-1146 chunk C).
 * History:  MEH-4452 (creation).
 */
import { captureException } from "@/lib/sentry-capture";
import { API_URL } from "@/lib/env";
import { serverFetch } from "@/lib/server-fetch";
import { PRODUCER_CACHE } from "@/lib/producer-cache"; // MEH-4637

// Same short timeout and no retry as the page's other side lists: these rows
// are not worth a slow first byte.
const OTHERS_TIMEOUT_MS = 2500;
// The reads useProducerData makes, with the same limits.
const SIMILAR_LIMIT = 3;
const NEARBY_LIMIT = 12;

/** @param {Record<string, string | number>} params */
async function listProducers(params) {
  const query = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  const res = await serverFetch(
    `${API_URL}/producers?${query}`,
    PRODUCER_CACHE,
    { timeoutMs: OTHERS_TIMEOUT_MS, retries: 0 },
  );
  if (!res.ok) throw Object.assign(new Error(`/producers: ${res.status}`), { status: res.status });
  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

/**
 * Both rows, or null when either read failed (the browser then reads them, as
 * before — a missing row must never cost the page).
 * @param {{ id: string, city?: string | null, categories?: { id?: number | string }[] | null }} producer
 * @returns {Promise<{ similar: any[], nearby: any[] } | null>}
 */
export async function getOtherBusinesses(producer) {
  const catId = producer.categories?.[0]?.id;
  try {
    const [similar, nearby] = await Promise.all([
      catId ? listProducers({ category: catId, exclude: producer.id, limit: SIMILAR_LIMIT }) : Promise.resolve([]),
      producer.city ? listProducers({ city: producer.city, exclude: producer.id, limit: NEARBY_LIMIT }) : Promise.resolve([]),
    ]);
    // useProducerData's rule: three similar or none.
    return { similar: similar.length >= SIMILAR_LIMIT ? similar.slice(0, SIMILAR_LIMIT) : [], nearby };
  } catch (err) {
    // A 429 is the per-IP limit on the server's one egress address
    // (SYSTEM_MAP «What gives first» 3) — expected under a crawl.
    if (/** @type {{ status?: number }} */ (err)?.status !== 429) {
      captureException(err, { level: "warning", extra: { producerId: producer.id } });
    }
    return null;
  }
}
