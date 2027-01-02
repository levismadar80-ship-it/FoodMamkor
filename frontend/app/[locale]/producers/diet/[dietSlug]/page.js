// @ts-check
/**
 * Module:   producers-diet-landing
 * Purpose:  /producers/diet/[dietSlug] — the six indexable diet landing pages
 *           (MEH-1935). Uber-Eats template: breadcrumb → H1 → editorial intro →
 *           sibling chips → SSR'd filtered grid → copy-honesty line → FAQ, with
 *           ItemList + FAQPage + BreadcrumbList JSON-LD.
 * Touches:  nothing — read-only against GET /producers.
 * Does NOT: own the slug config (lib/diet-pages.js), the labels
 *           (lib/attribute-labels.js) or the JSON-LD shape (lib/seo.js).
 * Related:  MEH-1204 §B (hub-and-spoke internal links), MEH-1754 + MEH-1045
 *           (a 404 must mean "genuinely absent", and must be pre-streaming),
 *           MEH-1934 (unblocks the two `backed: false` slugs).
 * History:  MEH-1935 (creation, 2026-08-07).
 */
import { fetchRatingSortEnabled } from "@/lib/rating-sort-source";
import LandingSort from "@/components/landing/LandingSort";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import BusinessListHeading from "@/components/BusinessListHeading";
import BusinessCardGrid from "@/components/BusinessCardGrid";
import BusinessListBar from "@/components/BusinessListBar";
import LandingCityButton from "@/components/landing/LandingCityButton";
import LandingFilterRow from "@/components/landing/LandingFilterRow";
import { cardImagePriority } from "@/lib/card-image-priority";
import ProducerCard from "@/components/ProducerCard";
import Breadcrumb from "@/components/Breadcrumb";
import { API_URL } from "@/lib/env";
import { serverFetch } from "@/lib/server-fetch"; // MEH-977: timeout + transient-retry
import { urlForLocalePath } from "@/lib/i18n-seo";
import { landingMetadata } from "@/lib/landing-listing";
import { buildDietPageJsonLd, serializeJsonLd } from "@/lib/seo";
import {
  BACKED_DIET_PAGES,
  DIET_PAGE_MIN,
  dietPageLabel,
  dietPagePath,
  getDietPage,
  isDietPageBacked,
} from "@/lib/diet-pages";
import SectionHeading from "@/components/ui/SectionHeading";
import BackLink from "@/components/ui/BackLink";
import { producerPath } from "@/lib/producer-path";
import PageTitle from "@/components/ui/PageTitle";
import { topCategoryList } from "@/lib/top-categories"; // MEH-4459
import { LISTING_PAGE_SIZE } from "@/lib/listing-page-size";
import { uiNames } from "@/components/ui/UiNames";

/**
 * MEH-4459: the meta description names the categories most common among the
 * businesses it lists (the same rows the grid shows), not a hand-written
 * example list that drifts from the catalog. `_types` falls back to the plain
 * key when no listed business has a named category.
 * @param {((key: string, values?: Record<string, string>) => string) & { has?: (key: string) => boolean }} t
 * @param {{ attribute: string }} entry
 * @param {Array<{categories?: Array<{slug?: string}>}>} items
 * @param {string} locale
 */
function dietDescription(t, entry, items, locale) {
  const key = `pages.${entry.attribute}.meta_description`;
  // A page whose copy has no `_types` variant (no-added-sugar keeps its
  // approved editorial intro, MEH-2527) reads the plain key.
  const hasTypes = typeof t.has === "function" && t.has(`${key}_types`);
  const types = hasTypes ? topCategoryList(items, locale) : "";
  return types ? t(`${key}_types`, { types }) : t(key);
}

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// How many businesses the SSR'd grid renders. The ItemList JSON-LD mirrors
// exactly this set, so a crawler sees the same businesses in the markup and in
// the structured data.
const PER_PAGE = LISTING_PAGE_SIZE;

/**
 * MEH-1754 — the failure semantics are the whole point of this function, so
 * read before changing it.
 *
 * A 404 tells Google the page is GONE and de-indexing starts; a 5xx says "try
 * later". So the ONLY thing that may become notFound() here is a genuine
 * "fewer than DIET_PAGE_MIN businesses match" — a real, answered fact. Every
 * transport failure THROWS instead, reaching app/[locale]/error.js with a 5xx
 * and a Sentry event. Do NOT add a bare `catch` that returns an empty list:
 * that is precisely the swallow which made the 28/07 incident invisible for
 * four hours, and here it would silently 404 six indexable pages during any
 * backend wobble.
 */
async function fetchDietProducers(filterParam, limit) {
  const url = `${API_URL}/producers?${filterParam}=true&limit=${limit}&offset=0`;
  const res = await serverFetch(url, { next: { revalidate: 60 } });
  if (!res.ok) {
    /** @type {Error & { status?: number, filterParam?: string }} */
    const err = new Error(
      `diet listing failed: ${res.status} ${res.statusText} (filter=${filterParam})`,
    );
    err.status = res.status;
    err.filterParam = filterParam;
    throw err;
  }
  // An ABSENT X-Total-Count means "unknown", not "zero" — and the difference
  // is a de-indexing event. `Number(null || 0)` would quietly resolve to 0,
  // drop under the threshold and 404 all six pages the moment the backend
  // stopped sending the header. That is the MEH-1754 class wearing a different
  // hat: believing a negative the query never actually established. Unknown
  // therefore throws (5xx) exactly like any other transport fault; only a
  // header we really read may put a page below the threshold.
  const rawTotal = res.headers.get("x-total-count");
  const total = Number(rawTotal);
  if (rawTotal === null || !Number.isFinite(total)) {
    /** @type {Error & { status?: number, filterParam?: string }} */
    const err = new Error(
      `diet listing missing X-Total-Count (filter=${filterParam}) — refusing to infer an empty result`,
    );
    err.status = 502;
    err.filterParam = filterParam;
    throw err;
  }
  const items = await res.json();
  return { items: Array.isArray(items) ? items : [], total };
}

/**
 * Resolve a slug to a servable page, or null.
 *
 * Two independent gates, and they are NOT redundant:
 *   1. `backed` — does the backend implement this filter at all? FastAPI
 *      ignores an unknown query param, so an unbacked slug would return the
 *      whole catalog and pass a count check while showing a grid that
 *      contradicts its own H1 (see lib/diet-pages.js).
 *   2. `total >= DIET_PAGE_MIN` — the thin-content / doorway-page gate.
 */
// MEH-1944: React.cache() was implemented here and REVERTED. Measured, not
// assumed — see the ticket. `cache` is exported from react@18.3.1 only under
// the `react-server` condition, which Next supplies inside the RSC graph but
// vitest does not: the wrapped module stops importing under test, and
// __tests__/DietLandingPage.test.jsx drops from 32 tests to "no tests" while
// the full suite still reports 0 failed. Silent coverage loss in exchange for
// eliminating one duplicate read that costs nothing correctness-wise.
//
// DO NOT re-apply without first giving vitest a `cache` (an alias or a mock).
// That is a harness change, outside this ticket's single-file scope.
async function resolveDietPage(slug) {
  const entry = getDietPage(slug);
  if (!isDietPageBacked(entry)) return null;
  const { items, total } = await fetchDietProducers(entry.filterParam, PER_PAGE);
  if (total < DIET_PAGE_MIN) return null;
  return { entry, items, total };
}

/**
 * Sibling chips = MEH-1204 §B internal linking. A chip may only point at a
 * cell that itself passes the gate — a chip to a sub-threshold page is a link
 * to a 404, which §B calls out explicitly.
 *
 * Fails OPEN (chip omitted) when a sibling's count can't be read: losing one
 * internal link is a cosmetic degradation, whereas throwing would 500 this
 * page over an unrelated sibling's wobble. Distinct from the page's own fetch
 * above, which must throw — there the answer IS the page.
 */
async function fetchServableSiblings(currentSlug) {
  const others = BACKED_DIET_PAGES.filter((p) => p.slug !== currentSlug);
  const counts = await Promise.all(
    others.map((p) =>
      fetchDietProducers(p.filterParam, 1)
        .then((r) => r.total)
        // MEH-1944: the fail-open is deliberate and UNCHANGED — 0 still drops
        // the chip. What was missing is any trace of it. A silent `catch`
        // here means that if sibling counts start failing, the chip row simply
        // empties and looks like a legitimately thin catalog; there is no
        // symptom to notice and nothing to search for. That is the silent-except
        // class `.claude/rules/` documents, and the cheapest exit from it is a
        // line naming WHICH sibling failed.
        .catch((err) => {
          console.warn(
            `[diet-page] sibling count failed for filterParam=${p.filterParam} — chip omitted (fail-open):`,
            err,
          );
          return 0;
        }),
    ),
  );
  return others.filter((_, i) => counts[i] >= DIET_PAGE_MIN);
}

export async function generateMetadata({ params }) {
  const { dietSlug, locale } = await params;
  // MEH-1045: notFound() HERE (pre-streaming, before the [locale] loading.js
  // boundary flushes the shell) is what makes the response a REAL 404. A
  // page-level notFound() alone streams 200 + 404 UI, and bots keep crawling
  // the soft-404.
  const resolved = await resolveDietPage(dietSlug);
  if (!resolved) notFound();

  const { entry } = resolved;
  const [t, tRoot] = await Promise.all([
    getTranslations({ locale, namespace: "diet_pages" }),
    getTranslations({ locale }),
  ]);
  const label = dietPageLabel(entry, tRoot);
  const path = dietPagePath(entry.slug);
  const title = t("meta_title", { label });
  const description = dietDescription(t, entry, resolved.items, locale);
  // MEH-4406: the metadata shape is shared with the category and region pages.
  return landingMetadata({ title, description, path, locale });
}

export default async function DietLandingPage({ params }) {
  const { dietSlug, locale } = await params;
  setRequestLocale(locale);

  const resolved = await resolveDietPage(dietSlug);
  if (!resolved) notFound();
  const { entry, items, total } = resolved;

  const t = await getTranslations({ locale, namespace: "diet_pages" });
  // MEH-1944 §3: the grid is capped at PER_PAGE with no pagination, so a reader
  // who sees exactly 24 cannot know there are more (labels.md §Indicators —
  // truncation without disclosure is a defect). The counter reuses the SAME
  // key ProducersClient.jsx renders off the same X-Total-Count header
  // (`producers.discovery.showing_count`), and the link text reuses the map
  // pane's `show_all` — zero new strings, so rule 22 is satisfied by reuse.
  // Ruling: MEH-1944 description, 02/09 + 03/09 (option a, no new copy).
  const [tProducers, tMap, tRoot, siblings, ratingEnabled] = await Promise.all([
    getTranslations({ locale, namespace: "producers" }),
    getTranslations({ locale, namespace: "map" }),
    getTranslations({ locale }),
    fetchServableSiblings(entry.slug), // MEH-4467: needs only the slug
    fetchRatingSortEnabled(),
  ]);
  const label = dietPageLabel(entry, tRoot);
  const path = dietPagePath(entry.slug);
  // The markup says what the page shows.
  const intro = t(`pages.${entry.attribute}.intro`);
  // t.raw: the FAQ is an ARRAY of {question, answer} in messages/*.json.
  // MEH-1935: coerce non-arrays, matching the hardening in lib/seo.js. `??` is
  // NOT enough — next-intl returns the KEY PATH (a string) for a missing
  // message, not undefined, so it would sail past the nullish check and reach
  // `.map` below as a string. lib/seo.js already defended its own copy of this
  // value; the render site did not, which is the asymmetry this closes.
  const rawFaq = t.raw(`pages.${entry.attribute}.faq`);
  const faq = Array.isArray(rawFaq) ? rawFaq : [];

  const jsonLd = buildDietPageJsonLd({
    label,
    pageUrl: urlForLocalePath(path, locale),
    intro,
    faq,
    // Locale-correct item URLs. `${SITE_URL}${path}` would emit the Hebrew URL
    // on the /en page, so the structured data would point somewhere other than
    // the links the page itself renders (which go through @/i18n/navigation) —
    // and other than each item's own per-locale canonical.
    items: items.map((p) => ({
      name: p.name,
      url: urlForLocalePath(
        producerPath(p),
        locale,
      ),
    })),
    locale,
    producersUrl: urlForLocalePath("/producers", locale),
    producersLabel: t("breadcrumb_producers"),
  });

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-8 md:py-12">
      {jsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
        />
      )}

      <Breadcrumb
        className="mb-4"
        items={[
          { href: "/producers", label: t("breadcrumb_producers") },
          { label },
        ]}
      />

      <LandingCityButton filterQuery={`${entry.filterParam}=1`} />
      <LandingFilterRow
        label={t("siblings_aria")}
        testId="diet-chips"
        current={{ label, href: "/producers", removeLabel: tRoot("map.filter.aria.remove", { label }) }}
        links={siblings.map((s) => ({ key: s.slug, href: dietPagePath(s.slug), label: dietPageLabel(s, tRoot) }))}
      />
      <BusinessListBar mapHref={`/map?${entry.filterParam}=true`} noFloatingMap className="mt-3"
        sort={items.length > 1 && <LandingSort filterQuery={`${entry.filterParam}=1`} ratingEnabled={ratingEnabled} />}>
        <PageTitle kind="count" data-testid="diet-count-line">
          {t("count_line", { count: total, products: t(`pages.${entry.attribute}.products`) })}
        </PageTitle>
      </BusinessListBar>
      <p className="mt-1 max-w-read text-sm text-fg-muted">{intro}</p>

      <BusinessListHeading />
      <BusinessCardGrid className="mt-3 md:mt-8">
        {items.map((p, i) => (
          <ProducerCard key={p.id} producer={p} referrer="diet-landing" statedBadges={[entry.attribute]} imagePriority={cardImagePriority(i)} />
        ))}
      </BusinessCardGrid>

      {/*
        MEH-1944 §3 — truncation disclosure. Rendered ONLY when the header says
        more exist than the grid shows (total > items.length); a page whose
        whole set fits gets no counter, so the 0/1/many × shown/hidden cells
        are: fits → nothing · overflows → "מציגות 24 מתוך N" + a link to the
        catalog with this diet's own filter already applied (the MEH-293
        EXISTS filter /producers?<filterParam>=true consumes).
      */}
      {total > items.length && (
        <p className="mt-4 text-sm text-fg-muted" data-testid="diet-truncation">
          <span>
            {tProducers("discovery.showing_count", { loaded: items.length, total })}
          </span>
          {" · "}
          <Link
            href={`/producers?${entry.filterParam}=true`}
            className="text-primary text-link"
            data-testid="diet-truncation-link"
          >
            {tMap("pane.show_all")}
          </Link>
        </p>
      )}

      {/*
        MEH-1507 copy-honesty: these are any-product, self-declared labels. The
        line states WHO established the marking and at what scope, in the same
        words on every one of the six pages.
      */}
      <p className="mt-6 text-sm text-fg-muted">{t("honesty")}</p>

      <section className="mt-12 max-w-3xl">
        <SectionHeading size="content" className="text-fg">{t("faq_heading")}</SectionHeading>
        <dl className="mt-4 space-y-6">
          {/*
            Keyed by index, not by question text: the copy contract only
            requires each question to be non-empty, not unique, so a future
            editor repeating one would collide the keys. The list is static and
            ordered, which is exactly the case where an index key is safe.
          */}
          {faq.map((f, i) => (
            <div key={i}>
              <dt className="font-semibold text-fg">{f.question}</dt>
              <dd className="mt-1 max-w-read leading-relaxed text-fg-muted">{uiNames(f.answer)}</dd>
            </div>
          ))}
        </dl>
      </section>

      <p className="mt-10">
        <BackLink href="/producers" label={t("back_to_hub")} />
      </p>
    </div>
  );
}
