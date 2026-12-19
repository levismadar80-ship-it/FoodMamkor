// @ts-check
/**
 * Module:   categories-page
 * Purpose:  /categories «כל הקטגוריות» (MEH-4615, Sapir 11/12, «בהשראת וולט»):
 *           every category that has businesses, as tiles with a glyph and a
 *           business count, under the six department headings of the chip row.
 * Touches:  nothing — read-only against GET /categories and
 *           GET /producers?category=<id> (the totals), both on the server, so
 *           the tiles and their counts are in the first frame (rule 44).
 * Does NOT: decide the groups, the order or the links (lib/categories-page.js),
 *           draw a diet or service filter (those stay filters on /producers),
 *           or own the count read (lib/landing-listing.js categoryTotals, the
 *           same cached read the business page's category link uses).
 * Related:  app/[locale]/producers/[category]/page.js (the pages a tile opens
 *           from 5 businesses) · app/[locale]/categories/CategoryGroups.jsx.
 * History:  MEH-4615 (creation, 17/12/2026).
 */
import { getTranslations, setRequestLocale } from "next-intl/server";

import Breadcrumb from "@/components/Breadcrumb";
import BackLink from "@/components/ui/BackLink";
import PageTitle from "@/components/ui/PageTitle";
import { categoryLabel } from "@/lib/category-label";
import { buildCategoryGroups, CATEGORIES_PAGE_PATH, UNGROUPED_KEY } from "@/lib/categories-page";
import { categoryTotals, fetchLandingCategories, landingMetadata } from "@/lib/landing-listing";
import CategoryGroups from "./CategoryGroups";

// Same opt-out as the other server-read landing pages (producers/season).
export const instant = false;

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const [t, tRoot] = await Promise.all([
    getTranslations({ locale, namespace: "categories_page" }),
    getTranslations({ locale }),
  ]);
  return landingMetadata({
    title: tRoot("producers.filters.category_all"),
    description: t("meta_description"),
    path: CATEGORIES_PAGE_PATH,
    locale,
  });
}

/** @param {{ params: Promise<{ locale: string }> }} props */
export default async function CategoriesPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  // A failed category list throws (the error page), never an empty page that
  // reads as "no categories" (MEH-1754). Partial results omit unknown tiles;
  // if no positive count remains, an unknown count also uses the error page.
  const categories = await fetchLandingCategories();
  const [t, tRoot, tCell, tPages, totals] = await Promise.all([
    getTranslations({ locale, namespace: "categories_page" }),
    getTranslations({ locale }),
    getTranslations({ locale, namespace: "region_pages" }),
    getTranslations({ locale, namespace: "category_pages" }),
    categoryTotals(categories, { directory: true }),
  ]);
  const groups = buildCategoryGroups(categories, totals).map((g) => ({
    key: g.key,
    heading: g.key === UNGROUPED_KEY ? tPages("chips_categories") : tRoot(`map_category_chips.${g.key}`),
    tiles: g.tiles.map((tile) => ({
      key: String(tile.category.id),
      href: tile.href,
      label: categoryLabel(tRoot, tile.category),
      count: t("count", { count: tile.total }),
      glyphSource: tile.category,
    })),
  }));
  const title = tRoot("producers.filters.category_all");

  return (
    // A div: the layout already renders <main id="main-content"> (MEH-4605).
    <div className="mx-auto w-full max-w-6xl px-4 py-8 md:py-12" data-testid="categories-page">
      <Breadcrumb className="mb-4" items={[{ href: "/producers", label: tCell("breadcrumb_producers") }, { label: title }]} />
      <PageTitle kind="page">{title}</PageTitle>
      {groups.length === 0 ? (
        <div className="mt-6 max-w-3xl" data-testid="categories-empty">
          <p className="text-base text-fg">{t("empty")}</p>
        </div>
      ) : (
        <CategoryGroups groups={groups} />
      )}
      <p className="mt-10">
        <BackLink href="/producers" label={tCell("back_to_hub")} />
      </p>
    </div>
  );
}
