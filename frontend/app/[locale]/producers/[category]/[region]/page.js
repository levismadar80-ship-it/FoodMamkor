// @ts-check
/**
 * Module:   producers-category-region-landing
 * Purpose:  /producers/[category]/[region] — a landing page per category x
 *           region cell (MEH-2790, child B of MEH-1204). Breadcrumb → H1 →
 *           count line → SSR'd grid → sibling chips → back link.
 * Touches:  nothing — read-only against GET /producers and GET /categories.
 * Does NOT: own the threshold or the path shape (lib/region-pages.js), the
 *           region → cities mapping (data/regions.js), or the category slugs
 *           (the backend mints those). No ItemList JSON-LD (child D) and no
 *           editorial intro (child C) — deliberately out of scope here.
 * Related:  app/[locale]/producers/diet/[dietSlug]/page.js — the template this
 *           mirrors, including its failure semantics; MEH-1754 + MEH-1045 (a
 *           404 must mean "genuinely absent", and must be pre-streaming).
 * History:  MEH-2790 (creation, 2026-11-07).
 */
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { Link } from "@/i18n/navigation";
import BusinessListHeading from "@/components/BusinessListHeading";
import BusinessCardGrid from "@/components/BusinessCardGrid";
import BusinessListBar from "@/components/BusinessListBar";
import ProducerCard from "@/components/ProducerCard";
import Breadcrumb from "@/components/Breadcrumb";
import { fetchLandingCategories, fetchListing, landingMetadata } from "@/lib/landing-listing";
import {
  REGION_KEYS,
  REGION_PAGE_MIN,
  categoryPagePath,
  getRegion,
  regionCitiesQuery,
  regionPagePath,
} from "@/lib/region-pages";
import BackLink from "@/components/ui/BackLink";
import Heading from "@/components/ui/Heading";
import { cardImagePriority } from "@/lib/card-image-priority";
// MEH-3076: the category name follows the locale (category_names.<slug>).
import { categoryLabel } from "@/lib/category-label";
import LandingCityButton from "@/components/landing/LandingCityButton";
import PageTitle from "@/components/ui/PageTitle";
import { LISTING_PAGE_SIZE } from "@/lib/listing-page-size";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

const PER_PAGE = LISTING_PAGE_SIZE;

/**
 * MEH-1754 — a 404 de-indexes, so only a genuine "fewer than REGION_PAGE_MIN"
 * may become notFound(); every transport failure and an absent X-Total-Count
 * THROW. MEH-4406 moved the read itself to lib/landing-listing.js
 * (fetchListing), which the category and region pages share; read its header
 * before changing it.
 */
function fetchCell(categoryId, regionKey, limit) {
  return fetchListing(`category=${encodeURIComponent(categoryId)}&${regionCitiesQuery(regionKey)}`, limit);
}

/**
 * Resolve a (categorySlug, regionKey) pair to a servable page, or null.
 *
 * `null` is reserved for answered absences: an unknown region key, an unknown
 * category slug, or a cell under the threshold. Anything unanswered throws.
 */
async function resolveCell(categorySlug, regionKey) {
  if (!getRegion(regionKey)) return null;
  const categories = await fetchLandingCategories();
  const category = categories.find((c) => c.slug === categorySlug);
  if (!category) return null;
  const { items, total } = await fetchCell(category.id, regionKey, PER_PAGE);
  if (total < REGION_PAGE_MIN) return null;
  return { category, regionKey, items, total };
}

/**
 * Sibling chips = MEH-1204 §B internal linking: the same category in other
 * regions, and the same region in other categories. A chip may only point at
 * a cell that itself passes the gate — a chip to a sub-threshold page is a
 * link to a 404, which §B calls out explicitly.
 *
 * Fails OPEN (chip omitted) when a sibling's count cannot be read, with a
 * line naming which one: losing an internal link is cosmetic, whereas
 * throwing would 500 this page over an unrelated sibling's wobble. Distinct
 * from the page's own fetch, which must throw — there the answer IS the page.
 *
 * COST: at most (regions − 1) + (categories − 1) counts, each `limit=1`, all
 * concurrent, behind `revalidate: 60`. With 7 regions and 18 categories that
 * is 23 reads against a 120/minute endpoint. The sitemap, which would
 * otherwise walk all 126 cells, prunes first — see sitemap.js.
 */
async function fetchServableSiblings(category, regionKey, categories) {
  const countOf = (cat, region) =>
    fetchCell(cat.id, region, 1)
      .then((r) => r.total)
      .catch((err) => {
        console.warn(
          `[region-page] sibling count failed for category=${cat.slug} region=${region} — chip omitted (fail-open):`,
          err,
        );
        return 0;
      });

  const otherRegions = REGION_KEYS.filter((key) => key !== regionKey);
  const otherCategories = categories.filter((c) => c.id !== category.id);

  const [regionTotals, categoryTotals] = await Promise.all([
    Promise.all(otherRegions.map((key) => countOf(category, key))),
    Promise.all(otherCategories.map((cat) => countOf(cat, regionKey))),
  ]);

  return {
    sameCategory: otherRegions.filter((_key, i) => regionTotals[i] >= REGION_PAGE_MIN),
    sameRegion: otherCategories.filter((_cat, i) => categoryTotals[i] >= REGION_PAGE_MIN),
  };
}

export async function generateMetadata({ params }) {
  const { category: categorySlug, region: regionKey, locale } = await params;
  // MEH-1045: notFound() HERE (pre-streaming, before the [locale] loading.js
  // boundary flushes the shell) is what makes the response a REAL 404. A
  // page-level notFound() alone streams 200 + 404 UI, and bots keep crawling
  // the soft-404.
  const resolved = await resolveCell(categorySlug, regionKey);
  if (!resolved) notFound();

  const { category, total } = resolved;
  const [t, tRootMeta] = await Promise.all([
    getTranslations({ locale, namespace: "region_pages" }),
    getTranslations({ locale }),
  ]);
  const categoryName = categoryLabel(tRootMeta, category);
  const regionIn = t(`regions.${regionKey}`);
  const path = regionPagePath(categorySlug, regionKey);
  const title = t("meta_title", { category: categoryName, region_in: regionIn });
  const description = t("meta_description", {
    count: total,
    category: categoryName,
    region_in: regionIn,
  });
  // MEH-4406: the metadata shape is shared with the category and region pages.
  return landingMetadata({ title, description, path, locale });
}

export default async function RegionLandingPage({ params }) {
  const { category: categorySlug, region: regionKey, locale } = await params;
  setRequestLocale(locale);

  const resolved = await resolveCell(categorySlug, regionKey);
  if (!resolved) notFound();
  const { category, items, total } = resolved;

  // MEH-4467: the translators and the category list do not depend on each other.
  const [t, tRoot, categories] = await Promise.all([
    getTranslations({ locale, namespace: "region_pages" }),
    getTranslations({ locale }),
    fetchLandingCategories(),
  ]);
  const categoryName = categoryLabel(tRoot, category);
  const regionIn = t(`regions.${regionKey}`);
  const heading = t("h1", { category: categoryName, region_in: regionIn });

  const siblings = await fetchServableSiblings(category, regionKey, categories);

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-8 md:py-12">
      <Breadcrumb
        className="mb-4"
        items={[{ href: "/producers", label: t("breadcrumb_producers") }, { label: heading }]}
      />

      <LandingCityButton regionName={t(`region_names.${regionKey}`)} categoryId={category.id} withoutRegion={categoryPagePath(categorySlug)} />
      <PageTitle kind="tool">{categoryName}<span className="sr-only">{heading.replace(categoryName, "")}</span></PageTitle>
      <BusinessListBar mapHref={`/map?category=${category.id}&region=${regionKey}`} noFloatingMap className="mt-3">
        <p className="text-base text-fg-muted max-md:text-sm" data-testid="region-count-line">
          {t("count_line_in", { count: total, region_in: regionIn })}
        </p>
      </BusinessListBar>

      <BusinessListHeading />
      <BusinessCardGrid className="mt-2 md:mt-8">
        {items.map((producer, i) => (
          <ProducerCard
            key={producer.id}
            producer={producer}
            referrer="region-landing"
            statedCategory={category.id}
            // MEH-2233: the LCP here is a first-row card photo.
            imagePriority={cardImagePriority(i)}
          />
        ))}
      </BusinessCardGrid>

      {siblings.sameCategory.length > 0 && (
        <nav
          aria-label={t("chips_same_category", { category: categoryName })}
          className="mt-10"
          data-testid="region-chips-same-category"
        >
          <Heading level={2} size={5} className="text-fg-muted">
            {t("chips_same_category", { category: categoryName })}
          </Heading>
          <ul className="mt-3 flex flex-wrap gap-2">
            {siblings.sameCategory.map((key) => (
              <li key={key}>
                <Link
                  href={regionPagePath(categorySlug, key)}
                  className="inline-flex items-center min-h-touch md:min-h-8 rounded-full border border-border bg-surface px-4 py-2 text-sm text-fg transition-colors hover:border-primary hover:text-primary"
                >
                  {/* Anchor text is the TARGET's full H1 (MEH-1204 §B): a chip
                      reading only «בשרון» tells a crawler nothing about what it
                      links to. */}
                  {t("h1", { category: categoryName, region_in: t(`regions.${key}`) })}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}

      {siblings.sameRegion.length > 0 && (
        <nav
          aria-label={t("chips_same_region", { region_in: regionIn })}
          className="mt-8"
          data-testid="region-chips-same-region"
        >
          <Heading level={2} size={5} className="text-fg-muted">
            {t("chips_same_region", { region_in: regionIn })}
          </Heading>
          <ul className="mt-3 flex flex-wrap gap-2">
            {siblings.sameRegion.map((cat) => (
              <li key={cat.id}>
                <Link
                  href={regionPagePath(cat.slug, regionKey)}
                  className="inline-flex items-center min-h-touch md:min-h-8 rounded-full border border-border bg-surface px-4 py-2 text-sm text-fg transition-colors hover:border-primary hover:text-primary"
                >
                  {t("h1", { category: categoryLabel(tRoot, cat), region_in: regionIn })}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}

      <p className="mt-10">
        <BackLink href="/producers" label={t("back_to_hub")} />
      </p>
    </div>
  );
}
