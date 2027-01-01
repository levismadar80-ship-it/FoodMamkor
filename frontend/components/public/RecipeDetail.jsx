// @ts-check
"use client";

/**
 * RecipeDetail — MEH-591 chunk 4/4 of the producer-recipes epic.
 *
 * Full public recipe view rendered on /[slug]/recipes/[recipe_id].
 * Sections (top → bottom):
 *   1. Hero image — edge to edge on a phone, framed on desktop; share +
 *      save circles in its corner, as on the business page (MEH-2558)
 *   2. Breadcrumb: «בית › business» on a computer (the recipe itself for screen readers), nothing on a phone
 *   3. The shared head (EntityHead): title, description, the business,
 *   4. and prep / cook / servings as icon tiles at its end
 *   5. Ingredients (tap to cross off) beside the steps from lg — the
 *      ingredients card is sticky so it stays in view while cooking
 *   6. Steps with large numerals
 *   7. Related products (hidden entirely when none are linked)
 *   8. Producer contact CTA — PrimaryContactButton + profile link
 *   9. Back link to the producer page
 *
 * Pure render — no fetching. The parent page does both fetches and
 * passes hydrated objects.
 *
 * History: MEH-591 (creation); MEH-1149 (contact CTA — closes the
 * conversion dead-end found in audit MEH-1144 G7); MEH-2543 (NYT Cooking /
 * BBC Good Food layout — byline up top, fact tiles, ingredients beside steps,
 * cross-off ingredients; approved 29/10, proposal QjE2yYUSvDwK7BtYToEvM6);
 * MEH-2558 (share + save on the hero).
 */

import { useState } from "react";
import Image from "next/image";
import { Clock, CookingPot, Users, Check, Minus, Plus } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation"; // MEH-2543: next/link dropped the /en prefix
import { optimizeCloudinary } from "@/lib/cloudinary";
import BusinessProducts from "@/components/business/BusinessProducts";
import EntityHead from "@/components/business/EntityHead";
import PrimaryContactButton from "@/components/PrimaryContactButton";
import { ContactCircle, takesSiteOrdersFirst } from "@/components/public/OrderBar"; // MEH-4692
import { buttonLook } from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import SaveButton from "@/components/SaveButton"; // MEH-2558
import ShareButton from "@/components/ShareButton";
import Seed from "@/components/brand/Seed"; // MEH-2844
import Breadcrumb from "@/components/Breadcrumb"; // MEH-3080: one trail owner
import { seedColorFor } from "@/lib/brand-seeds";
import { splitRecipeLines } from "@/lib/recipe-lines"; // MEH-2540
import { MAX_SERVINGS, MIN_SERVINGS, clampServings, scaleRecipeLine } from "@/lib/recipe-scale"; // MEH-3121
import SectionHeading from "@/components/ui/SectionHeading";
import ReportButton from "@/components/ReportButton"; // MEH-4182
import IconButton from "@/components/ui/IconButton";
import Pressable from "@/components/ui/Pressable";
import { hebrewLang } from "@/lib/hebrew-lang";
import { toggleInSet } from "@/lib/toggle-in-set";
import { SIDE_CARD_STICKY } from "@/components/ui/side-card";

// Tailwind needs the literal class names — never build `grid-cols-${n}`.
const FACT_COLS = { 1: "grid-cols-1", 2: "grid-cols-2", 3: "grid-cols-3" };

// The detail labels end in a colon for the old inline strip («זמן הכנה:»);
// a tile puts the label on its own line, where the colon reads as noise.
const tileLabel = (label) => label.replace(/:\s*$/, "");

function FactTile({ icon: Icon, label, value }) {
  return (
    <div className="flex flex-col items-center gap-1 px-2 py-3 text-center">
      <Icon size={24} className="text-primary" aria-hidden="true" />
      <span className="text-sm text-fg-muted">{label}</span>
      <span className="text-base font-bold text-text">{value}</span>
    </div>
  );
}

// MEH-3121: − n + for the number of servings. 44px buttons; the number is
// announced when it changes.
function ServingsStepper({ value, onChange, t }) {
  const btn =
    "w-11 h-11 grid place-items-center rounded-full border border-border text-text hover:border-primary focus-ring aria-disabled:opacity-50 aria-disabled:hover:border-border aria-disabled:cursor-default";
  // aria-disabled, not disabled: a button that disables itself under the
  // finger drops keyboard focus to the page.
  const step = (next, blocked) => () => !blocked && onChange(clampServings(next));
  const atMin = value <= MIN_SERVINGS;
  const atMax = value >= MAX_SERVINGS;
  return (
    <div className="mb-2 flex flex-wrap items-center justify-between gap-3" data-testid="servings-stepper">
      <span className="text-base font-medium text-text">{t("servings_stepper_label")}</span>
      <div className="flex items-center gap-2">
        <IconButton
          className={btn}
          label={t("servings_less")}
          aria-disabled={atMin}
          onClick={step(value - 1, atMin)}
        >
          <Minus size={18} weight="bold" aria-hidden="true" />
        </IconButton>
        <span
          className="min-w-8 text-center text-lg font-bold text-text tabular-nums"
          aria-live="polite"
          data-testid="servings-value"
        >
          {value}
        </span>
        <IconButton
          className={btn}
          label={t("servings_more")}
          aria-disabled={atMax}
          onClick={step(value + 1, atMax)}
        >
          <Plus size={18} weight="bold" aria-hidden="true" />
        </IconButton>
      </div>
    </div>
  );
}

export default function RecipeDetail({ recipe, producer, relatedProducts }) {
  const t = useTranslations("recipes.detail");
  const tRoot = useTranslations(); // MEH-4692: the business page's «להזמנה» label
  const ingredients = splitRecipeLines(recipe.ingredients);
  const steps = splitRecipeLines(recipe.instructions);

  // A url that resolves but fails to load (the MEH-1925 Cloudinary 401) falls
  // through to the no-photo strip — same derived-state pattern as RecipeCard.
  const heroSrc = recipe.image_url ? optimizeCloudinary(recipe.image_url) : null;
  const [failedSrc, setFailedSrc] = useState(null);
  const showPhoto = heroSrc && failedSrc !== heroSrc;

  // Empty on the server. ShareButton only reads it inside its click handler
  // and never renders it, so the two values cannot cause a hydration mismatch.
  const pageUrl =
    typeof window === "undefined"
      ? ""
      : `${window.location.origin}${window.location.pathname}`;

  const [checked, setChecked] = useState(() => new Set());
  // MEH-3121: the reader can change the number of servings; the amount each
  // line starts with follows. Only when the recipe states its servings.
  const baseServings = recipe.servings ? clampServings(recipe.servings) : null;
  const [servings, setServings] = useState(baseServings);
  const scaled = baseServings !== null && servings !== baseServings;
  const shownIngredients = scaled
    ? ingredients.map((line) => scaleRecipeLine(line, servings / baseServings))
    : ingredients;
  const toggleIngredient = (i) => setChecked((prev) => toggleInSet(prev, i));

  const facts = [
    recipe.prep_time_min && {
      icon: Clock,
      label: tileLabel(t("prep_time_label")),
      value: `${recipe.prep_time_min} ${t("minutes_unit")}`,
    },
    recipe.cook_time_min && {
      icon: CookingPot,
      label: tileLabel(t("cook_time_label")),
      value: `${recipe.cook_time_min} ${t("minutes_unit")}`,
    },
    recipe.servings && {
      icon: Users,
      label: tileLabel(t("servings_label")),
      value: recipe.servings,
    },
  ].filter(Boolean);

  return (
    <article className="max-w-7xl mx-auto pb-10">
      {/* Hero. No photo → a low strip, never a tall empty box. MEH-2844:
          the strip carries the recipe card's seed (MEH-2833 board 8 —
          RecipeCard.jsx: same Seed, same props, the recipe's own colour)
          instead of the old Leaf, on the same sand (background-alt) as the
          card plate. It is cropped in the START-top corner, opposite the
          share/save pair (top-3 end-3), so it never sits under a control. */}
      <div className="relative md:px-4 md:pt-6">
        {/* MEH-2558: share + save, the business page's hero pair
            (ImageGallery) — same corner, same circles. MEH-2671: that corner
            is inline-END (top-left in RTL) and the heart leads, per the
            Apple/Material bidi rule (actions trail). Sits on the no-photo
            strip too, so the actions never depend on the photo. */}
        <div
          className="absolute top-3 end-3 md:top-9 md:end-7 z-10 flex items-center gap-2"
          data-testid="recipe-hero-actions"
        >
          <SaveButton itemType="recipe" itemId={recipe.id} itemName={recipe.title} />
          <ShareButton
            variant="overlay"
            subject="recipe"
            url={pageUrl}
            title={recipe.title}
            description={recipe.description}
          />
        </div>
        {showPhoto ? (
          <div data-entity-photo="" className="relative aspect-[4/3] md:aspect-[21/9] bg-green-50 md:rounded-lg overflow-hidden">
            <Image
              src={heroSrc}
              alt={recipe.title}
              fill
              priority
              sizes="(max-width: 767px) 100vw, 1248px"
              className="object-cover"
              onError={() => setFailedSrc(heroSrc)}
            />
          </div>
        ) : (
          <div
            className="relative h-24 md:h-28 bg-background-alt md:rounded-lg overflow-hidden"
            data-testid="recipe-hero-missing"
          >
            <Seed
              color={seedColorFor(recipe.id).fill}
              size={70}
              rotate={-36}
              highlight
              className="absolute -top-[46px] -start-[30px] pointer-events-none rtl:-scale-x-100"
            />
          </div>
        )}
      </div>

      <div className="px-4">
        {/* MEH-3080 (15/12): the shared trail «בית › business», on a computer
            only — the same component as every other page. */}
        <Breadcrumb
          className="mt-4"
          items={[{ href: `/${producer.slug}`, label: producer.name }, { label: recipe.title }]}
        />

        <header className="max-w-3xl">
          <div className="mt-5 lg:mt-4">
            <EntityHead
              testId="recipe"
              photo={Boolean(showPhoto)}
              title={recipe.title}
              lead={recipe.description}
              kind={{ Icon: CookingPot, label: t("eyebrow") }}
              business={{ ...producer, href: `/${producer.slug}` }}
            >
          {facts.length > 0 && (
            <div
              className={`mt-4 grid max-lg:-mx-4 max-lg:-mb-4 ${FACT_COLS[facts.length]} border-t lg:border-b border-border [&>*+*]:border-s [&>*+*]:border-border`}
              data-testid="recipe-facts"
            >
              {facts.map((f) => (
                <FactTile key={f.label} {...f} />
              ))}
            </div>
          )}
            </EntityHead>
          </div>
        </header>

        <div className="mt-8 grid grid-cols-1 gap-10 lg:grid-cols-[340px_1fr] lg:items-start">
          {ingredients.length > 0 && (
            <Card as="section" padding="lg" className={SIDE_CARD_STICKY}>
              <SectionHeading size="content" className="mb-3">
                {t("ingredients_heading")}
              </SectionHeading>
              {baseServings !== null && (
                <ServingsStepper value={servings} onChange={setServings} t={t} />
              )}
              <ul className="divide-y divide-border">
                {shownIngredients.map((line, i) => {
                  const on = checked.has(i);
                  return (
                    <li key={i}>
                      <Pressable
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleIngredient(i)}
                        className="w-full min-h-touch flex items-center gap-3 py-2 text-start focus-ring rounded-sm"
                      >
                        <span
                          aria-hidden="true"
                          className={`shrink-0 w-5 h-5 rounded border grid place-items-center transition-colors ${
                            on ? "bg-primary border-primary" : "border-fg-muted/50"
                          }`}
                        >
                          {on && <Check size={14} weight="bold" className="text-white" />}
                        </span>
                        <span className={on ? "text-fg-muted line-through" : "text-text"}>
                          {line}
                        </span>
                      </Pressable>
                    </li>
                  );
                })}
              </ul>
              {scaled && (
                <p className="mt-3 text-sm text-fg-muted" data-testid="servings-note">
                  {t("servings_note", { n: servings })}
                </p>
              )}
            </Card>
          )}

          {/* lg:pt-5: level with the heading inside the padded ingredients card (MEH-4467). */}
          <div className={`min-w-0 ${ingredients.length > 0 ? "lg:pt-5" : ""}`}>
            {steps.length > 0 && (
              <section>
                <SectionHeading size="content" className="mb-4">
                  {t("instructions_heading")}
                </SectionHeading>
                <ol className="space-y-6">
                  {steps.map((step, i) => (
                    <li key={i} className="flex gap-4">
                      <span
                        aria-hidden="true"
                        className="shrink-0 w-8 text-center font-headline-lg text-3xl font-bold text-primary leading-none"
                      >
                        {i + 1}
                      </span>
                      <p className="text-lg leading-relaxed text-text/90 whitespace-pre-line pt-0.5" lang={hebrewLang(step)}>
                        {step}
                      </p>
                    </li>
                  ))}
                </ol>
              </section>
            )}

            {relatedProducts && relatedProducts.length > 0 && (
              <section className="mt-10">
                <SectionHeading size="content" className="mb-3">
                  {t("related_products_heading")}
                </SectionHeading>
                <BusinessProducts
                  products={relatedProducts}
                  producerId={producer.id}
                  hrefFor={(p) => `/${producer.slug}?product=${encodeURIComponent(p.id)}`}
                />
              </section>
            )}

            <section className="mt-6">
              {takesSiteOrdersFirst(producer) ? (
                <div className="flex items-center gap-3" data-testid="recipe-site-order-row">
                  <ContactCircle producer={producer} testId="recipe-site-order-contact" />
                  <Link href={`/${producer.slug}#section-products`} className={`${buttonLook("primary", "lg")} flex-1`} data-testid="recipe-site-order-cta">
                    {tRoot("producer.detail.order_cart.cta")}
                  </Link>
                </div>
              ) : (
                <PrimaryContactButton producer={producer} />
              )}
            </section>

            {/* MEH-4182: last, small and grey. Signed-in only. */}
            <ReportButton kind="recipe" itemId={recipe.id} className="mt-6 block" />
          </div>
        </div>
      </div>
    </article>
  );
}
