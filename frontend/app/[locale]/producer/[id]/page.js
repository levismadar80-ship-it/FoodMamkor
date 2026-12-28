// @ts-check
import { notFound, permanentRedirect } from "next/navigation";
import { routing } from "@/i18n/routing";
import { isSlugShaped } from "@/lib/slug";
import { isOwnerPreview } from "@/lib/owner-preview";
import staticRoutes from "@/lib/static-routes.json";
import ProducerDetail from "./ProducerDetail";
import { buildProducerMetadata, buildJsonLd, serializeJsonLd, buildPageUrl, SITE_URL } from "@/lib/seo";
import { buildUntranslatedEntityMeta, buildEntityTitle, OG_LOCALE } from "@/lib/i18n-seo";
import { ProducerDetailSchema } from "@/lib/schemas"; // MEH-1752: the detail contract
import { fetchSsrEntity } from "@/lib/ssr-entity-fetch";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

const ROUTE = "/[locale]/producer/[id]";

// MEH-1885: validate the payload, report the mismatch, render anyway.
// Decision locked in docs/audits/producer-detail-page-validation.md §6 —
// `.parse()` would turn a silent SEO defect into an availability incident, and
// `notFound()` is forbidden here (the MEH-1754 indexing-risk class). Neither is
// re-litigated; this is the third row of that table.
//
// Reporting was inline at all four SSR sites (MEH-1885's "four call sites,
// one pattern, inline"); the four identical copies became
// lib/ssr-entity-fetch.js in MEH-3465. Call shape from lib/api.js:141.
// 404 / 422 are ordinary outcomes (deleted producer, crawler on a stale URL)
// and return null without a report; every other non-ok reports and throws
// (MEH-2101's three-way table, which replaced §6's "never throw").
function getProducer(id) {
  // MEH-3465: the three-way fetch (null = missing, throw = unavailable) and
  // its reporting live in lib/ssr-entity-fetch.js, shared by four pages.
  return fetchSsrEntity({ path: "/producers", id, route: ROUTE, noun: "producer", schema: ProducerDetailSchema });
}

// MEH-476 PR 3b2: per-page hreflang for producer-by-id route. D1 title
// format ({name} | brand) applied per-locale.
// MEH-1060 (SEO-01): when the producer has a slug, canonical + hreflang must
// point to the slug URL — matching the JSON-LD @id/url (buildPageUrl) and the
// sitemap entry, so the three SEO signals agree instead of self-canonicaling
// to /producer/{id}. buildPageUrl is the single owner of the slug-vs-id
// preference; strip SITE_URL to get the relative path buildAlternates expects.
// 404 (no producer) keeps the /producer/{id} path.
export async function generateMetadata(props) {
  const params = await props.params;
  const { id, locale } = params;
  const producer = await getProducer(id);
  // MEH-2101 / MEH-3024: this renders the not-found UI, but it does NOT set
  // the status — in Next 16 generateMetadata streams too, so it measured 200
  // on production (13/11). The real 404 is minted by middleware.js (the
  // /producer/<id> existence check, MEH-3024) before the page runs.
  // An admin opening a hidden test business (lib/owner-preview.js): the
  // anonymous read cannot see it, so say nothing indexable.
  if (!producer && isOwnerPreview(await props.searchParams)) {
    return { title: { absolute: buildEntityTitle(null, locale) }, robots: { index: false, follow: false } };
  }
  if (!producer) notFound();

  const path = producer ? buildPageUrl(producer).replace(SITE_URL, "") : `/producer/${id}`;
  // MEH-3638: Hebrew-only main content — no hreflang pair, /en is noindex.
  const { alternates, robots: untranslatedRobots } = buildUntranslatedEntityMeta(path, locale);

  if (!producer) {
    return {
      // title.absolute prevents layout's `%s | brand` template double-suffix.
      title: { absolute: buildEntityTitle(null, locale) },
      // MEH-476 followup: 404 paths should not be indexed even though
      // they still emit valid hreflang (so cross-locale 404s are linked).
      robots: { index: false, follow: false },
      alternates,
    };
  }

  const base = buildProducerMetadata(producer, locale);
  return {
    ...base,
    // MEH-2853: plain title — the layout template `%s | <brand>` adds the brand.
    title: producer.name,
    openGraph: {
      ...base.openGraph,
      locale: OG_LOCALE[locale],
    },
    alternates,
    ...(untranslatedRobots ? { robots: untranslatedRobots } : {}),
  };
}

function ProducerJsonLd({ producer, locale }) {
  const jsonLd = buildJsonLd(producer, locale);
  if (!jsonLd) return null;
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
    />
  );
}

// MEH-3708: where a business with a slug lives — /{slug} (he) or
// /{locale}/{slug}, with the request's query kept (?product=, ?from=, ?rt=).
function slugTarget(slug, locale, searchParams) {
  const prefix = locale === routing.defaultLocale ? "" : `/${locale}`;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams || {})) {
    for (const v of [].concat(value)) query.append(key, v);
  }
  const qs = query.toString();
  return `${prefix}/${encodeURIComponent(slug)}${qs ? `?${qs}` : ""}`;
}

export default async function ProducerPage(props) {
  const params = await props.params;
  const producer = await getProducer(params.id);
  // generateMetadata already 404s this case; belt-and-braces for the body.
  const searchParams = (await props.searchParams) || {};
  // The browser asks again with the admin's own token; the backend decides.
  if (!producer && isOwnerPreview(searchParams)) return <ProducerDetail key={params.id} />;
  if (!producer) notFound();
  // MEH-3708: the real 308 is minted by middleware.js; this covers the
  // requests it skips (a router prefetch, a fail-open lookup). ?preview=1
  // stays here, as in the middleware.
  const servable = producer.slug && isSlugShaped(producer.slug) &&
    !staticRoutes.routes.includes(producer.slug.toLowerCase());
  if (servable && !isOwnerPreview(searchParams)) {
    permanentRedirect(slugTarget(producer.slug, params.locale, searchParams));
  }

  return (
    <>
      <ProducerJsonLd producer={producer} locale={params.locale} />
      {/* MEH-3819: keyed like the slug route (MEH-1151), so a client move to
          another business starts its lists and its wait from empty instead of
          painting the previous business's events first. */}
      <ProducerDetail key={params.id} />
    </>
  );
}
