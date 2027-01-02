// @ts-check
/**
 * Module:   producers-region-landing
 * Purpose:  /producers/region/[region] — every business LOCATED in a region,
 *           any category (MEH-4406). Opens by itself at REGION_PAGE_MIN, the
 *           threshold of the category x region cells (MEH-2790).
 * Touches:  nothing — read-only against GET /producers and GET /categories.
 * Does NOT: count businesses that only deliver into the region (`?cities=` is
 *           "located in", backend producers.py), own the threshold or paths
 *           (lib/region-pages.js), or the reads (lib/landing-listing.js).
 * Related:  app/[locale]/producers/[category]/page.js (category across the
 *           country); app/[locale]/producers/[category]/[region]/page.js.
 * History:  MEH-4406 (creation, 2026-12-07).
 */
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { topCategoryList } from "@/lib/top-categories"; // MEH-4459
import LandingListingPage from "@/components/landing/LandingListingPage";
import { categoryLabel } from "@/lib/category-label";
import { fetchLandingCategories, fetchListing, landingMetadata, landingBodyLabels, landingJsonLd, siblingTotal } from "@/lib/landing-listing";
import {
  REGION_KEYS,
  REGION_PAGE_MIN,
  getRegion,
  regionCitiesQuery,
  regionOnlyPagePath,
  regionPagePath,
} from "@/lib/region-pages";
import { LISTING_PAGE_SIZE } from "@/lib/listing-page-size";

// @next-codemod-ignore Cache Components adoption: same opt-out as the cell route.
export const instant = false;

const PER_PAGE = LISTING_PAGE_SIZE;

/**
 * The page for a region key, or null for an answered absence (unknown key,
 * or fewer than REGION_PAGE_MIN). Anything unanswered throws (MEH-1754).
 *
 * @param {string} regionKey
 */
async function resolveRegionPage(regionKey) {
  if (!getRegion(regionKey)) return null;
  const { items, total } = await fetchListing(regionCitiesQuery(regionKey), PER_PAGE);
  if (total < REGION_PAGE_MIN) return null;
  return { items, total };
}

/**
 * Chips (MEH-1204 §B): the category x region cells of this region that pass
 * the gate, and the other regions whose own page passes it. Fails open.
 *
 * @param {string} regionKey
 */
async function regionPageSiblings(regionKey) {
  // MEH-4406: only the chips need the category list, so it fails open like
  // siblingTotal: a /categories wobble drops the category chips, not the page.
  const categories = await fetchLandingCategories().catch((error) => {
    console.warn("[landing] category list failed — category chips omitted (fail-open):", error);
    return [];
  });
  const otherRegions = REGION_KEYS.filter((key) => key !== regionKey);
  const cities = regionCitiesQuery(regionKey);
  const [categoryTotals, regionTotals] = await Promise.all([
    Promise.all(
      categories.map((c) => siblingTotal(`category=${encodeURIComponent(c.id)}&${cities}`, `${c.slug}/${regionKey}`)),
    ),
    Promise.all(otherRegions.map((key) => siblingTotal(regionCitiesQuery(key), `region/${key}`))),
  ]);
  return {
    categories: categories.filter((_c, i) => categoryTotals[i] >= REGION_PAGE_MIN),
    regions: otherRegions.filter((_k, i) => regionTotals[i] >= REGION_PAGE_MIN),
  };
}

export async function generateMetadata({ params }) {
  const { region: regionKey, locale } = await params;
  // MEH-1045: notFound() here, before streaming, is what makes a real 404.
  const resolved = await resolveRegionPage(regionKey);
  if (!resolved) notFound();
  const t = await getTranslations({ locale, namespace: "region_only_pages" });
  const tCell = await getTranslations({ locale, namespace: "region_pages" });
  const regionIn = tCell(`regions.${regionKey}`);
  const title = t("h1", { region_in: regionIn });
  // MEH-4459: the categories most common on the region's first listing page
  // (PER_PAGE rows, the same rows the page shows); no second fetch.
  const types = topCategoryList(resolved.items, locale);
  const description = types
    ? t("meta_description_types", { count: resolved.total, region_in: regionIn, types })
    : t("meta_description", { count: resolved.total, region_in: regionIn });
  return landingMetadata({ title, description, path: regionOnlyPagePath(regionKey), locale });
}

export default async function RegionOnlyLandingPage({ params }) {
  const { region: regionKey, locale } = await params;
  setRequestLocale(locale);
  const resolved = await resolveRegionPage(regionKey);
  if (!resolved) notFound();
  const { items, total } = resolved;

  const t = await getTranslations({ locale, namespace: "region_only_pages" });
  const tCell = await getTranslations({ locale, namespace: "region_pages" });
  const tRoot = await getTranslations({ locale });
  const regionIn = tCell(`regions.${regionKey}`);
  const heading = t("h1", { region_in: regionIn });
  const siblings = await regionPageSiblings(regionKey);

  const jsonLd = landingJsonLd({
    heading,
    path: regionOnlyPagePath(regionKey),
    items,
    locale,
    producersLabel: tCell("breadcrumb_producers"),
  });

  const chipGroups = [
    {
      heading: t("chips_categories", { region_in: regionIn }),
      testId: "region-only-chips-categories",
      links: siblings.categories.map((c) => ({
        key: c.slug,
        href: regionPagePath(c.slug, regionKey),
        label: tCell("h1", { category: categoryLabel(tRoot, c), region_in: regionIn }),
      })),
    },
    {
      heading: t("chips_regions"),
      testId: "region-only-chips-regions",
      links: siblings.regions.map((key) => ({
        key,
        href: regionOnlyPagePath(key),
        label: t("h1", { region_in: tCell(`regions.${key}`) }),
      })),
    },
  ];

  return (
    <LandingListingPage
      mapHref={`/map?region=${regionKey}`}
      title={null}
      cityButton={{ regionName: tCell(`region_names.${regionKey}`), withoutRegion: "/producers" }}
      referrer="region-only-landing"
      jsonLd={jsonLd}
      heading={heading}
      items={items}
      chipGroups={chipGroups}
      {...landingBodyLabels(tCell, total)}
      countLine={tCell("count_line_in", { count: total, region_in: regionIn })}
    />
  );
}
