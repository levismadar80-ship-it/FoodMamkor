// @ts-check
/**
 * Module:   producers-category-landing
 * Purpose:  /producers/[category] — one landing page per category across the
 *           whole country (MEH-4406). Opens by itself at REGION_PAGE_MIN
 *           businesses, like the category x region cells (MEH-2790), which no
 *           cell reached on 7/12 while two categories did nationally.
 * Touches:  nothing — read-only against GET /producers and GET /categories.
 * Does NOT: own the threshold or the paths (lib/region-pages.js) or the reads
 *           and their failure semantics (lib/landing-listing.js); no editorial
 *           intro (MEH-1204 child C, copy is Sapir's).
 * Related:  app/[locale]/producers/[category]/[region]/page.js (the cells this
 *           page links to); app/[locale]/producers/region/[region]/page.js.
 * History:  MEH-4406 (creation, 2026-12-07).
 */
import { fetchRatingSortEnabled } from "@/lib/rating-sort-source";
import { cache } from "react";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import LandingListingPage from "@/components/landing/LandingListingPage";
import { categoryLabel } from "@/lib/category-label";
import { CATEGORIES_PAGE_PATH } from "@/lib/categories-page";
import { fetchCategoryListing, fetchLandingCategories, landingMetadata, landingBodyLabels, landingJsonLd, siblingTotal } from "@/lib/landing-listing";
import {
  REGION_KEYS,
  REGION_PAGE_MIN,
  RESERVED_CATEGORY_SLUGS,
  categoryPagePath,
  regionCitiesQuery,
  regionPagePath,
} from "@/lib/region-pages";
import { LISTING_PAGE_SIZE } from "@/lib/listing-page-size";

// @next-codemod-ignore Cache Components adoption: same opt-out as the cell route.
export const instant = false;

const PER_PAGE = LISTING_PAGE_SIZE;

/**
 * The page for a category slug, or null. `null` only for answered absences:
 * a reserved or unknown slug, or fewer than REGION_PAGE_MIN businesses.
 * Anything unanswered throws (MEH-1754, see lib/landing-listing.js).
 *
 * @param {string} categorySlug
 */
// React.cache: one read for generateMetadata + the page (see [slug]/page.js).
const resolveCategoryPage = cache(async function resolveCategoryPage(categorySlug) {
  if (RESERVED_CATEGORY_SLUGS.includes(categorySlug)) return null;
  const categories = await fetchLandingCategories();
  const category = categories.find((c) => c.slug === categorySlug);
  if (!category) return null;
  // The count and first page have separate cache keys. Only the shared count
  // may gate the route, so a directory link cannot disagree with this 404.
  const { total: eligibilityTotal } = await fetchCategoryListing(category.id);
  if (eligibilityTotal < REGION_PAGE_MIN) return null;
  const { items, total } = await fetchCategoryListing(category.id, PER_PAGE);
  return { category, categories, items, total };
});

/**
 * Chips (MEH-1204 §B): this category in each region whose cell passes the
 * gate, and the other categories whose own national page passes it.
 *
 * @param {{ id: number, slug: string }} category
 * @param {{ id: number, slug: string }[]} categories
 */
async function categoryPageSiblings(category, categories) {
  const others = categories.filter((c) => c.id !== category.id);
  const [regionTotals, categoryTotals] = await Promise.all([
    Promise.all(
      REGION_KEYS.map((key) =>
        siblingTotal(`category=${encodeURIComponent(category.id)}&${regionCitiesQuery(key)}`, `${category.slug}/${key}`),
      ),
    ),
    Promise.all(others.map((c) => siblingTotal(`category=${encodeURIComponent(c.id)}`, c.slug))),
  ]);
  return {
    regions: REGION_KEYS.filter((_k, i) => regionTotals[i] >= REGION_PAGE_MIN),
    categories: others.filter((_c, i) => categoryTotals[i] >= REGION_PAGE_MIN),
  };
}

export async function generateMetadata({ params }) {
  const { category: categorySlug, locale } = await params;
  // MEH-1045: notFound() here, before streaming, is what makes a real 404.
  const resolved = await resolveCategoryPage(categorySlug);
  if (!resolved) notFound();
  const [t, tRootMeta] = await Promise.all([
    getTranslations({ locale, namespace: "category_pages" }),
    getTranslations({ locale }),
  ]);
  const name = categoryLabel(tRootMeta, resolved.category);
  const title = t("h1", { category: name });
  const description = t("meta_description", { count: resolved.total, category: name });
  return landingMetadata({ title, description, path: categoryPagePath(categorySlug), locale });
}

export default async function CategoryLandingPage({ params }) {
  const { category: categorySlug, locale } = await params;
  setRequestLocale(locale);
  const resolved = await resolveCategoryPage(categorySlug);
  if (!resolved) notFound();
  const { category, categories, items, total } = resolved;

  // MEH-4467: the three translators and the sibling totals do not depend on each other.
  const [t, tCell, tRoot, siblings, ratingEnabled] = await Promise.all([
    getTranslations({ locale, namespace: "category_pages" }),
    getTranslations({ locale, namespace: "region_pages" }),
    getTranslations({ locale }),
    categoryPageSiblings(category, categories),
    fetchRatingSortEnabled(),
  ]);
  const name = categoryLabel(tRoot, category);
  const heading = t("h1", { category: name });

  const jsonLd = landingJsonLd({
    heading,
    path: categoryPagePath(categorySlug),
    items,
    locale,
    producersLabel: tCell("breadcrumb_producers"),
  });

  const chipGroups = [
    {
      heading: t("chips_regions", { category: name }),
      testId: "category-chips-regions",
      links: siblings.regions.map((key) => ({
        key,
        href: regionPagePath(categorySlug, key),
        label: tCell("h1", { category: name, region_in: tCell(`regions.${key}`) }),
      })),
    },
    {
      heading: t("chips_categories"),
      testId: "category-chips-categories",
      links: [
        ...siblings.categories.map((c) => ({
          key: c.slug,
          href: categoryPagePath(c.slug),
          label: t("h1", { category: categoryLabel(tRoot, c) }),
        })),
        // MEH-4615: every category, grouped, including those under 5 businesses.
        { key: "all-categories", href: CATEGORIES_PAGE_PATH, label: tRoot("producers.filters.category_all") },
      ],
    },
  ];

  return (
    <LandingListingPage
      title={name}
      cityButton={{ categoryId: category.id, filterQuery: `category=${category.id}` }}
      ratingEnabled={ratingEnabled}
      referrer="category-landing"
      statedCategory={category.id}
      mapHref={`/map?category=${category.id}`}
      jsonLd={jsonLd}
      heading={heading}
      items={items}
      chipGroups={chipGroups}
      {...landingBodyLabels(tCell, total)}
    />
  );
}
