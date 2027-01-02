// @ts-check
"use client";

/**
 * RecipeCard — one recipe on the business page (MEH-591), linking to
 * /[slug]/recipes/[recipe_id].
 *
 * MEH-3006 (option B, Sapir's pick): a medium card in a sideways-scrolling
 * strip on phones — 4:3 photo, title, time/servings — with the next card
 * peeking past the edge so the strip reads as scrollable. The strip's height
 * is the same for 1 recipe or 10 (the old card was a full-width square that
 * filled a phone screen). From md up it stays one row, with arrows.
 * The card fills its box: the width is set by the row (ui/CardRail.jsx) or grid.
 *
 * No photo (or a photo that fails to load, MEH-1976): the MEH-2833 name plate
 * — the title in bold on sand + one seed in the recipe's colour.
 * Times: only a value > 0 is shown. Icons: Phosphor only (ADR-013).
 * RTL-safe: logical utilities only.
 * MEH-4447: `byline` (optional) names the business, for the home page block.
 */

import { useState } from "react";
import { Link } from "@/i18n/navigation";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { Clock, Users } from "@phosphor-icons/react";
import { optimizeCloudinary, IMAGE_RATIOS } from "@/lib/cloudinary";
import Seed from "@/components/brand/Seed";
import { seedColorFor } from "@/lib/brand-seeds";
import { hebrewLang } from "@/lib/hebrew-lang";
import Heading from "@/components/ui/Heading";
import Box from "@/components/ui/Box";

export default function RecipeCard({ slug, recipe, byline = null }) {
  const t = useTranslations("recipes.card");
  const totalMin =
    (recipe.prep_time_min || 0) + (recipe.cook_time_min || 0) || null;
  // The card fills the box its row or grid gives it: ≤ 240px in a phone's row,
  // up to ~400px in a tablet's (CardRail). 640 covers all but the widest at DPR 2.
  const imgSrc = optimizeCloudinary(recipe.image_url, {
    aspectRatio: IMAGE_RATIOS.card,
    width: 640,
  });
  // MEH-1976: a url that resolves but fails to load falls through to the
  // no-photo tile. The state holds the src that failed, so a new `imgSrc`
  // clears it with no effect.
  const [failedSrc, setFailedSrc] = useState(null);
  const imgError = failedSrc !== null && failedSrc === imgSrc;

  return (
    <Link
      href={`/${slug}/recipes/${recipe.id}`}
      data-testid="recipe-card"
      data-row-card=""
      className="group block rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
    >
      <Box tone="cream" bare className="relative w-full aspect-[4/3] overflow-hidden">
        {imgSrc && !imgError ? (
          <Image
            src={imgSrc}
            alt={recipe.title}
            fill
            sizes="(max-width: 767px) 62vw, (max-width: 1023px) 40vw, 360px"
            className="object-cover transition-transform duration-base ease-quart group-hover:scale-[1.02]"
            onError={() => setFailedSrc(imgSrc)}
          />
        ) : (
          // MEH-2833 name plate; it repeats the <h3> below, so aria-hidden.
          <div
            className="absolute inset-0 flex flex-col justify-end bg-background-alt p-3 pt-10"
            data-testid="recipe-image-missing"
            aria-hidden="true"
          >
            <Seed
              color={seedColorFor(recipe.id).fill}
              size={56}
              rotate={-36}
              highlight
              className="absolute -top-[36px] -end-[24px] pointer-events-none ltr:-scale-x-100"
            />
            <span
              className="relative font-headline-lg font-bold text-xl leading-[1.05] text-text line-clamp-3 [word-break:keep-all] [overflow-wrap:anywhere]"
              data-testid="recipe-name-plate"
              lang={hebrewLang(recipe.title)}
            >
              {recipe.title}
            </span>
          </div>
        )}
      </Box>
      {/* Two shared rows (globals.css «Align within each row only»): the title,
          then the business and the time, level across a row. */}
      <div className="pt-2" data-row-card-body="">
      <Heading level={3} size={3} className="line-clamp-2 group-hover:text-primary transition-colors" lang={hebrewLang(recipe.title)}>
        <bdi>{recipe.title}</bdi>
      </Heading>
      <div>
      {/* MEH-4447: on the home page the card names its business. */}
      {byline && (
        <p className="mt-0.5 text-sm text-fg-muted line-clamp-1" data-testid="recipe-card-byline">
          {byline}
        </p>
      )}
      {(totalMin || recipe.servings) && (
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-fg-muted">
          {totalMin && (
            <span className="inline-flex items-center gap-1.5">
              <Clock size={16} weight="regular" aria-hidden="true" />
              {totalMin} {t("minutes_suffix")}
            </span>
          )}
          {recipe.servings && (
            <span className="inline-flex items-center gap-1.5">
              <Users size={16} weight="regular" aria-hidden="true" />
              {recipe.servings} {t("servings_suffix")}
            </span>
          )}
        </div>
      )}
      </div>
      </div>
    </Link>
  );
}
