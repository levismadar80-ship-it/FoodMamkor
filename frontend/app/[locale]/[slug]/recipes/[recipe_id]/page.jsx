// @ts-check
/**
 * Public recipe detail page — MEH-591 chunk 4/4 of the producer-recipes epic.
 *
 * URL: /[locale]/[slug]/recipes/[recipe_id]
 * Server component. Fetches BOTH the producer (for breadcrumb + author
 * name + related-product hydration) and the recipe in parallel, then
 * renders <RecipeDetail> + <RecipeJsonLd> for SEO.
 *
 * 404 routes: producer-by-slug 404s OR recipe 404s — the latter covering
 * "not published+approved" too, since the backend already filters by
 * `published=true AND moderation_status='approved'` (chunks 1/2), so a 404
 * here covers both unknown-slug and not-yet-published recipes without
 * leaking the existence of the latter.
 *
 * MEH-1754: only a 404, 410 or 422 from the backend becomes a 404 here.
 * Any other failure (5xx/429/403, timeout, DNS) throws — see getJson below.
 */

import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import RecipeDetail from "@/components/public/RecipeDetail";
import RecipeJsonLd from "@/components/public/RecipeJsonLd";
import { API_URL } from "@/lib/env";
import { serverFetch } from "@/lib/server-fetch"; // MEH-977: timeout + transient-retry
import { buildUntranslatedEntityMeta, buildEntityTitle, OG_LOCALE } from "@/lib/i18n-seo";
import { buildRecipeBreadcrumbJsonLd, ogImage, serializeJsonLd } from "@/lib/seo"; // MEH-1062: recipe BreadcrumbList
import { brandNameFor } from "@/lib/constants";
import { siteOgImageUrl } from "@/lib/og-site-image";
import { decodeSlugParam } from "@/lib/slug"; // MEH-2534

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// MEH-1754: `null` means ONE thing — this entity does not exist. Every other
// failure throws, so it reaches app/[locale]/error.js (Hebrew copy + retry +
// Sentry) instead of rendering a silent not-found.
//
// MEASURED, and deliberately NOT claimed otherwise: on this route the HTTP
// status stays **200** for both outcomes — `app/[locale]/loading.js` flushes
// the shell before the throw, which is the same streaming mechanic MEH-1045
// documents for notFound(). So what the split buys here is the *page* and the
// *Sentry event*, not the status code: a backend 404 renders "לא מצאנו את הדף
// הזה" and a backend 500 renders "משהו השתבש — נסו שוב" (both verified at
// 375 + 1440 against a stub backend). Do not restate the sibling resolver's
// "the response carries a 5xx" for this route without re-measuring it.
// MEH-2109 removed app/[locale]/loading.js; the not-found case now answers a
// real 404 (local build, 03/12). The 500 case was not re-measured.
//
// REUSES: frontend/app/[locale]/[slug]/page.js:26-42 (getProducerBySlug,
// MEH-1754/PR #2514) — same split, same reason. This route is the sibling the
// original fix did not cover: its resolver still returned `null` for `!res.ok`
// and swallowed the catch, so a 404, a 500, a 429 and an 8s timeout were
// indistinguishable — all four rendered a silent 404 with no stack, no Sentry
// event and no error status. A 404 tells Google the page is GONE and it starts
// de-indexing, while a 5xx says "try later"; Next then caches the notFound()
// result on top (vercel/next.js#79497).
//
// Do NOT reintroduce a bare `catch` here.
async function getJson(path, slug) {
  const res = await serverFetch(`${API_URL}${path}`, { next: { revalidate: 60 } });
  // The genuine not-founds: 404, 410 and 422 become notFound(). For the
  // recipe leg that covers unpublished/unapproved too — the backend filters
  // them out (chunks 1/2), which is the existence-hiding this page relies on.
  // MEH-2534: 410 = the business was deleted; its recipes are gone with it.
  // 422 = the id itself is not one («/x/recipes/abc»): no such recipe, as in
  // lib/ssr-entity-fetch.js. It was thrown, and the visitor got a server error.
  if (res.status === 404 || res.status === 410 || res.status === 422) return null;
  if (!res.ok) {
    /** @type {Error & { status?: number, slug?: string }} */
    const err = new Error(
      `recipe page lookup failed: ${res.status} ${res.statusText} (path=${path})`
    );
    // Read by Sentry in app/[locale]/error.js; keeps slug+status on the event.
    err.status = res.status;
    err.slug = slug;
    throw err;
  }
  return res.json();
}

async function getProducerAndRecipe(rawSlug, recipeId) {
  // MEH-2534: a Hebrew slug arrives percent-encoded; encoding it again below
  // sent the backend `%25D7…` and 404'd every recipe of a Hebrew-slug business.
  const slug = decodeSlugParam(rawSlug);
  const [producer, recipe] = await Promise.all([
    getJson(`/producers/by-slug/${encodeURIComponent(slug)}`, slug),
    getJson(
      `/producers/${encodeURIComponent(slug)}/recipes/${encodeURIComponent(
        recipeId
      )}`,
      slug
    ),
  ]);
  return { producer, recipe };
}

// MEH-475 PR-C4b/chunk-1: first production use of getTranslations +
// generateMetadata. Pattern proof-of-concept for the rest of PR-C4b.
// MEH-476 PR 3b2: per-page hreflang via buildAlternates; og:locale per locale.
export async function generateMetadata(props) {
  const params = await props.params;
  const { locale, slug, recipe_id } = params;
  const [{ producer, recipe }, t] = await Promise.all([
    getProducerAndRecipe(slug, recipe_id),
    getTranslations("recipes.detail"),
  ]);
  const path = `/${slug}/recipes/${recipe_id}`;
  // MEH-3638: Hebrew-only main content — no hreflang pair, /en is noindex.
  const { alternates, robots: untranslatedRobots } = buildUntranslatedEntityMeta(path, locale);
  if (!producer || !recipe) {
    // MEH-476 followup: 404 paths should not be indexed even though they
    // still emit valid hreflang (so cross-locale 404s are linked).
    return {
      // MEH-2853: plain title — the layout template `%s | <brand>` adds the brand.
      title: t("meta_title_not_found"),
      robots: { index: false, follow: false },
      openGraph: { locale: OG_LOCALE[locale], images: [siteOgImageUrl(locale)] },
      alternates,
    };
  }
  const truncate = (s, n) =>
    s && s.length > n ? `${s.slice(0, n - 1)}…` : s || "";
  return {
    // MEH-2853: plain title — the layout template `%s | <brand>` adds the brand.
    title: t("meta_title_template", {
      recipeTitle: recipe.title,
      producerName: producer.name,
    }),
    description: truncate(recipe.description, 160),
    openGraph: {
      title: buildEntityTitle(`${recipe.title} | ${producer.name}`, locale),
      description: truncate(recipe.description, 160),
      // MEH-1060 (SEO-15): add og:url (self canonical) + siteName, mirroring the
      // producer-page precedent (lib/seo.js buildProducerMetadata).
      url: alternates.canonical,
      siteName: brandNameFor(locale),
      // MEH-2590: site image when the recipe has none — an omitted key is not
      // inherited from the layout, so the share preview had no image.
      images: recipe.image_url ? [ogImage(recipe.image_url)] : [siteOgImageUrl(locale)],
      type: "article",
      locale: OG_LOCALE[locale],
    },
    // MEH-1062 (SEO-05): entity-specific Twitter/X card reusing the recipe's
    // own image + title instead of the layout's generic site card.
    twitter: {
      card: "summary_large_image",
      title: buildEntityTitle(`${recipe.title} | ${producer.name}`, locale),
      description: truncate(recipe.description, 160),
      images: recipe.image_url ? [ogImage(recipe.image_url)] : [siteOgImageUrl(locale)],
    },
    alternates,
    ...(untranslatedRobots ? { robots: untranslatedRobots } : {}),
  };
}

export default async function PublicRecipePage(props) {
  const params = await props.params;
  const { producer, recipe } = await getProducerAndRecipe(
    params.slug,
    params.recipe_id
  );
  if (!producer || !recipe) notFound();

  // Hydrate related products by filtering producer.products on the
  // recipe's product_ids — same-producer invariant is enforced in
  // chunk 2 (cross-producer 422), so any IDs we don't find are stale.
  const productIds = new Set(recipe.product_ids || []);
  const relatedProducts = (producer.products || []).filter((p) =>
    productIds.has(p.id)
  );

  const canonicalUrl = `/${params.slug}/recipes/${recipe.id}`;

  // MEH-1062 (SEO-02): add the missing BreadcrumbList as a second server-
  // rendered script. RecipeJsonLd.jsx (the Recipe entity) stays untouched.
  const breadcrumbLd = buildRecipeBreadcrumbJsonLd(
    producer,
    recipe,
    canonicalUrl,
    params.locale,
  );

  return (
    <>
      <RecipeJsonLd
        recipe={recipe}
        producerName={producer.name}
        canonicalUrl={canonicalUrl}
      />
      {breadcrumbLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbLd) }}
        />
      )}
      {/* MEH-3121: keyed by recipe, so the servings the reader chose and the
          crossed-off lines never carry over to another recipe. */}
      <RecipeDetail
        key={recipe.id}
        recipe={recipe}
        producer={producer}
        relatedProducts={relatedProducts}
      />
    </>
  );
}
