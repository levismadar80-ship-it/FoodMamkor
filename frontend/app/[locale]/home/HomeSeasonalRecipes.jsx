// @ts-check
/**
 * Module:   HomeSeasonalRecipes
 * Purpose:  The «מתכונים מהעונה» homepage block (MEH-4447): recipes of the
 *           businesses whose season mark has not expired, each card naming
 *           its business. Renders nothing below 3 recipes.
 * Touches:  Nothing. Pure presentation over the rows the server shell fetched
 *           from GET /recipes/in-season (app/[locale]/page.js), so the block is
 *           in the first HTML and never pushes the page down after paint.
 * Related:  home/HomeSeasonalNow.jsx (the businesses in season, right above it,
 *           and the same 3-item threshold), components/public/RecipeCard.jsx.
 */
"use client";

import { useTranslations } from "next-intl";
import RecipeCard from "@/components/public/RecipeCard";
import SectionHeading from "@/components/ui/SectionHeading";
import { SEASONAL_MIN_PRODUCERS } from "@/app/[locale]/home/HomeSeasonalNow";

export default function HomeSeasonalRecipes({ recipes }) {
  const t = useTranslations("home.seasonal_recipes");
  const rows = Array.isArray(recipes) ? recipes : [];
  if (rows.length < SEASONAL_MIN_PRODUCERS) return null;
  return (
    <section
      className="max-w-7xl mx-auto px-4 pb-10"
      data-testid="home-seasonal-recipes"
      aria-labelledby="home-seasonal-recipes-heading"
    >
      <SectionHeading id="home-seasonal-recipes-heading" className="mb-4">
        {t("heading")}
      </SectionHeading>
      <div className="relative flex gap-3 overflow-x-auto scrollbar-hide snap-x snap-proximity -me-4 pe-4 md:grid md:grid-cols-3 md:gap-4 md:overflow-visible md:me-0 md:pe-0">
        {rows.map((r) => (
          <RecipeCard
            key={r.id}
            slug={r.producer_slug}
            recipe={r}
            byline={t("byline", { business: r.producer_name })}
          />
        ))}
      </div>
    </section>
  );
}
