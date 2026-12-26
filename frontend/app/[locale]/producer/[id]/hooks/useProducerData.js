// @ts-check
import { useCallback, useEffect, useRef, useState } from "react";
import * as Sentry from "@/lib/sentry-capture";

import api from "@/lib/api";
import { isRefusal } from "@/lib/errors";
import { ProducerDetailSchema } from "@/lib/schemas";
import { pushRecentlyViewed } from "@/lib/recently-viewed";
import { trackProducerView } from "@/lib/contact-tracking";

// MEH-1888: `.loose()` is MANDATORY here, not stylistic.
//
// `z.object` strips unknown keys by default, and ProducerDetailSchema declares
// 51 of ProducerDetailOut's 81 fields (measured 03/08/2026). A plain
// `.safeParse()` whose result reached `setProducer` would therefore DELETE 30
// fields from the object this page renders — including six the tree reads
// today: `established_year` (ProducerHeader.jsx:241), `products`
// (ProducerSections.jsx:112), `contact_name` + `owner_bio` (OwnerCard.jsx:31,
// :35), and `whatsapp_group` + `order_window` (ContactCard.jsx:125, :252).
//
// That is exactly the MEH-901 class this validation exists to prevent, and
// `lib/api-schemas.js` (removed in MEH-1748) documented the same trap with a measurement:
// `ProducerDetailSchema.parse` on a 12-key card fixture kept 2 (MEH-1713).
// `.loose()` is the Zod-4 spelling of `.passthrough()` — declared fields are
// validated, undeclared ones are kept.
//
// It returns a NEW schema and does not mutate ProducerDetailSchema, so the
// grid and /map keep their deliberate all-or-nothing stripping parse.
const ProducerDetailLoose = ProducerDetailSchema.loose();

/**
 * Owns the producer-page network surface — initial producer fetch,
 * recently-viewed localStorage write, and similar-producers
 * carousel feed. Verbatim extraction from ProducerDetail.jsx:90-98 +
 * :133-136 + :138-144 + :147-158, with effect declaration order
 * preserved so the network call sequence is unchanged.
 *
 * Effects fire in this order (same as pre-refactor):
 *   1. Producer fetch (gated on !initialProducer)
 *   2. pushRecentlyViewed(producer.id)
 *   3. /producers?category=<id>&exclude=<id>&limit=3
 *
 * The events list moved to useProducerActivities (MEH-3819), read with the
 * experiences and group buys so the three paint together.
 *
 * The IntersectionObserver effect from the same source file (StickyBar)
 * does NOT live here — see useStickyBar. (LazyReviews was retired by
 * MEH-3819: the reviews section mounts with the page.) It depends on
 * producer.id but not on the data this hook returns, so cross-hook ordering
 * shifts are functionally inert.
 */
// MEH-4452: `initialOtherBusinesses` — the similar + nearby rows read on the
// server ([slug]/get-other-businesses.js). When given, the two browser reads
// below are skipped: the band is already in the server HTML, and a second
// answer would only swap cards under the reader.
/** @param {{ params: any, fetchPath?: string | null, initialProducer?: any, initialOtherBusinesses?: { similar: any[], nearby: any[] } | null, isAdmin?: boolean }} args */
export function useProducerData({ params, fetchPath, initialProducer, initialOtherBusinesses = null, isAdmin = false }) {
  const [producer, setProducer] = useState(initialProducer);
  const [loading, setLoading] = useState(!initialProducer);
  // The read failed (no connection, 429, 5xx), as opposed to «no such business».
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [similarProducers, setSimilarProducers] = useState(initialOtherBusinesses?.similar ?? []);
  // MEH-1146 chunk C: discovery loop — more businesses in the same area (city).
  const [nearbyProducers, setNearbyProducers] = useState(initialOtherBusinesses?.nearby ?? []);
  const othersFromServer = initialOtherBusinesses != null;

  useEffect(() => {
    if (initialProducer) return;
    const path = fetchPath || `/producers/${params.id}`;
    api
      .get(path)
      .then((r) => {
        // MEH-1888: this is the fetch that feeds the RENDERED tree — page.js:73
        // renders <ProducerDetail /> with no props, so `initialProducer` is
        // null and the server fetch feeds only JSON-LD and metadata
        // (docs/audits/producer-detail-page-validation.md §0). Validation
        // therefore has to happen here, and it must not cost the visitor a
        // single field.
        const parsed = ProducerDetailLoose.safeParse(r.data);
        if (!parsed.success) {
          Sentry.captureMessage("Producer detail payload failed schema validation", {
            level: "warning",
            extra: { path, issues: parsed.error.issues },
          });
        }
        // On failure, the RAW response. A schema mismatch must never cost the
        // visitor the page — the report is for the operator, not a gate.
        setProducer(parsed.success ? parsed.data : r.data);
      })
      .catch((err) => {
        // Was `.catch(() => setProducer(null))` — same behaviour, no longer
        // silent (audit §1, "בליעה שקטה נוספת").
        Sentry.captureException(err, { extra: { path } });
        setFailed(!isRefusal(err));
        setProducer(null);
      })
      .finally(() => setLoading(false));
  }, [params.id, fetchPath, initialProducer, attempt]);

  const retry = () => {
    setFailed(false);
    setLoading(true);
    setAttempt((n) => n + 1);
  };

  // Refs MEH-4467 (Sapir's card, 23/12/2026): a business hidden with «עסק בדיקה»
  // (`noindex`) takes orders from an admin only, so a release can be checked on
  // the live site with a real order. The server read the page with no account,
  // so it says "no orders"; an admin's browser asks again with their token.
  // Customers never reach the read, and no public business is read twice.
  const testId = isAdmin && initialProducer?.noindex ? initialProducer.id : null;
  useEffect(() => {
    if (!testId) return;
    api
      .get(`/producers/${testId}`)
      .then(({ data }) => {
        setProducer((/** @type {any} */ p) =>
          p?.id === testId
            ? { ...p, takes_site_orders: data.takes_site_orders, custom_request_lead_days: data.custom_request_lead_days, popular_product_ids: data.popular_product_ids, locations: data.locations }
            : p,
        );
      })
      .catch((err) => Sentry.captureException(err, { extra: { path: `/producers/${testId}` } }));
  }, [testId]);

  // MEH-2159: report the page view from the BROWSER, once per producer.
  //
  // Deliberately NOT gated on the fetch branch above. On /{slug} the server
  // supplies `initialProducer` and that effect returns early ([slug]/page.js
  // :115), so anything living inside it never runs on the route every catalog,
  // search, map and home link actually points at — which is why that route
  // recorded zero views. This effect keys off `producer?.id`, which is
  // populated on both routes.
  //
  // The guard holds the last reported id, NOT a boolean. Two reasons, and the
  // boolean fails both: StrictMode double-invokes effects in development, and
  // [slug]/page.js:107-109 REUSES one ProducerDetail instance across slugs, so
  // a boolean would latch after the first business and silently stop counting
  // every one after it.
  const reportedViewFor = useRef(null);
  useEffect(() => {
    if (!producer?.id) return;
    if (reportedViewFor.current === producer.id) return;
    reportedViewFor.current = producer.id;
    // `?from=` lives on the PAGE url (ProducerCard.jsx:205). Read straight
    // off window rather than via useSearchParams: this hook is called from a
    // component with no Suspense boundary of its own, and useSearchParams
    // opts the whole subtree into client-side bailout. The value is only
    // ever read inside an effect, so there is no hydration mismatch to have.
    let referrer = null;
    try {
      referrer = new URLSearchParams(window.location.search).get("from");
    } catch {
      // no window / malformed query — a missing referrer is a valid view
    }
    trackProducerView(producer.id, referrer);
  }, [producer?.id]);

  // Task 13: save to recently viewed in localStorage. Storage shape +
  // 7-day TTL live in lib/recently-viewed.js (MEH-11) so the homepage
  // read site and this write site can't drift.
  useEffect(() => {
    if (!producer?.id) return;
    pushRecentlyViewed(producer.id);
  }, [producer?.id]);

  // MEH-102: fetch similar producers (same first category, excluding self)
  useEffect(() => {
    if (othersFromServer) return;
    if (!producer?.id || !producer?.categories?.length) return;
    const catId = producer.categories[0]?.id;
    if (!catId) return;
    api
      .get("/producers", { params: { category: catId, exclude: producer.id, limit: 3 } })
      .then((r) => {
        const list = Array.isArray(r.data) ? r.data : [];
        setSimilarProducers(list.length >= 3 ? list.slice(0, 3) : []);
      })
      .catch(() => setSimilarProducers([]));
  }, [producer?.id, producer?.categories, othersFromServer]);

  // MEH-1146 chunk C: discovery loop — fetch more businesses in the same city
  // (the "area" dimension, distinct from the category-based similarProducers).
  // REUSES: backend/app/routers/producers.py:49 (GET /producers city+exclude
  // params). The >= MIN_NEARBY_BUSINESSES render gate lives in ProducerSections.
  useEffect(() => {
    if (othersFromServer) return;
    if (!producer?.id || !producer?.city) return;
    api
      .get("/producers", { params: { city: producer.city, exclude: producer.id, limit: 12 } })
      .then((r) => setNearbyProducers(Array.isArray(r.data) ? r.data : []))
      .catch(() => setNearbyProducers([]));
  }, [producer?.id, producer?.city, othersFromServer]);

  // MEH-2705: the reviews section reports its live total; keep the header and
  // the sticky bar in step with it. Same object when nothing changed, so no
  // re-render loop and no effect keyed on `producer` re-fires for nothing.
  const setReviewsCount = useCallback((count) => {
    setProducer((p) =>
      p && typeof count === "number" && p.reviews_count !== count
        ? { ...p, reviews_count: count }
        : p,
    );
  }, []);

  return { producer, loading, failed, retry, attempt, similarProducers, nearbyProducers, setReviewsCount };
}
