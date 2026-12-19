// @ts-check
/**
 * RecipeJsonLd — MEH-591 chunk 4/4 of the producer-recipes epic.
 *
 * Emits a schema.org/Recipe JSON-LD <script> block for search engines.
 * Splits `ingredients` and `instructions` by newline so each line
 * becomes a separate `recipeIngredient` / `recipeInstructions` entry.
 *
 * Validation: paste the output of buildRecipeSchema() into
 * https://validator.schema.org — the schema must pass.
 *
 * Server-component-safe: pure props → string. No React hooks.
 */

import { serializeJsonLd, structuredImageUrl } from "@/lib/seo"; // MEH-1069: shared JSON-LD escaper; MEH-4190
import { splitRecipeLines } from "@/lib/recipe-lines"; // MEH-2540: shared with RecipeDetail
import { SITE_URL } from "@/lib/env";
import { MARKET } from "@/lib/site-region"; // MEH-4443

const ISO_MIN_LIMIT = 1440; // matches the Pydantic ge/le on prep/cook fields.

function minutesToIso8601(minutes) {
  // Schema.org expects an ISO 8601 duration. PnDTnHnMnS — we only ever
  // emit PT<H>H<M>M because recipes don't span days. Drop zero parts so
  // PT30M (not PT0H30M) — validator accepts both, the shorter form is
  // friendlier to crawlers.
  // MEH-741: return undefined (not null) for absent/invalid durations so the
  // key is stripped — `"prepTime": null` is invalid schema.org/Recipe JSON-LD
  // (a duration must be an ISO-8601 string or absent entirely).
  if (!minutes || minutes <= 0 || minutes > ISO_MIN_LIMIT) return undefined;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  let out = "PT";
  if (h) out += `${h}H`;
  if (m) out += `${m}M`;
  return out === "PT" ? undefined : out;
}

export function buildRecipeSchema({ recipe, producerName, canonicalUrl }) {
  const schema = {
    "@context": "https://schema.org",
    "@type": "Recipe",
    name: recipe.title,
    description: recipe.description || undefined,
    image: structuredImageUrl(recipe.image_url) || undefined, // MEH-4190: the R2 copy
    author: producerName
      ? { "@type": "Organization", name: producerName }
      : undefined,
    recipeIngredient: splitRecipeLines(recipe.ingredients),
    recipeInstructions: splitRecipeLines(recipe.instructions).map((step) => ({
      "@type": "HowToStep",
      text: step,
    })),
    prepTime: minutesToIso8601(recipe.prep_time_min),
    cookTime: minutesToIso8601(recipe.cook_time_min),
    recipeYield: recipe.servings ? String(recipe.servings) : undefined,
    // MEH-3177: schema.org wants an absolute URL; the page passes a path.
    url: canonicalUrl && canonicalUrl.startsWith("/") ? `${SITE_URL}${canonicalUrl}` : canonicalUrl,
    // MEH-3177: Google "recommended" for Recipe — the date part of created_at.
    datePublished: typeof recipe.created_at === "string" ? recipe.created_at.slice(0, 10) : undefined,
    inLanguage: MARKET.locale,
  };
  // Strip absent keys for a clean serialization. MEH-741: drop null too, so
  // no duration (or future optional) field can ever emit an invalid
  // `"key": null` into the JSON-LD.
  return Object.fromEntries(
    Object.entries(schema).filter(([, v]) => v !== undefined && v !== null)
  );
}

export default function RecipeJsonLd({ recipe, producerName, canonicalUrl }) {
  const schema = buildRecipeSchema({ recipe, producerName, canonicalUrl });
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(schema) }}
    />
  );
}
