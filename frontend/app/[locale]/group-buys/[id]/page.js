// @ts-check
import { isOwnerPreview } from "@/lib/owner-preview";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import GroupBuyDetailClient from "./GroupBuyDetailClient";
import { GroupBuyMetadataSchema } from "@/lib/schemas"; // MEH-1885: minimal metadata contract
import { GroupBuyProducerDeliverySchema } from "@/lib/api-responses-business";
import { fetchSsrEntity } from "@/lib/ssr-entity-fetch";
import { buildUntranslatedEntityMeta, OG_LOCALE } from "@/lib/i18n-seo";
import { shareCardMetadata } from "@/lib/share-card-metadata";
import { siteOgImageUrl } from "@/lib/og-site-image";
import { buildGroupBuyJsonLd, serializeJsonLd, clampDescription, ogImage } from "@/lib/seo"; // MEH-2478: Product + Offer JSON-LD

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// MEH-476 PR 3b2: per-page hreflang + per-locale title. Was no metadata at all.
// Fetches group-buy title server-side for D1 title format; gracefully falls
// back to seo.group_buy.title_fallback if API unreachable.
// MEH-1885: safeParse + Sentry + render the raw payload. Failure behaviour is
// decided in docs/audits/producer-detail-page-validation.md §6, with MEH-2101's
// three-way table: 404 → notFound(), any other failure throws (5xx), a bad
// payload still renders. Shared: lib/ssr-entity-fetch.js (MEH-3465).
const ROUTE = "/[locale]/group-buys/[id]";

function getGroupBuy(id) {
  // MEH-3465: the three-way fetch (null = missing, throw = unavailable) and
  // its reporting live in lib/ssr-entity-fetch.js, shared by four pages.
  return fetchSsrEntity({ path: "/group-buys", id, route: ROUTE, noun: "group-buy", schema: GroupBuyMetadataSchema });
}

// The business read with the group, on the server, so its pickup map is in
// the first frame. Read after load it arrived ~300px tall and pushed the
// allergens, «how it works» and the leave rule down (CLS 0.113 at 1280 on
// #8046). Optional: a failed read leaves the client's own read to fill it.
async function getGroupBuyProducer(producerId) {
  if (!producerId) return null;
  try {
    return await fetchSsrEntity({ path: "/producers", id: producerId, route: ROUTE, noun: "producer", schema: GroupBuyProducerDeliverySchema });
  } catch {
    // the business box is left out; fetchSsrEntity's read reported its own failure through serverFetch
    return null;
  }
}

export async function generateMetadata(props) {
  const params = await props.params;
  const { id, locale } = params;
  const [groupBuy, t] = await Promise.all([
    getGroupBuy(id),
    getTranslations({ locale, namespace: "seo.group_buy" }),
  ]);
  const path = `/group-buys/${id}`;
  // MEH-3638: Hebrew-only main content — no hreflang pair, /en is noindex.
  const { alternates, robots: untranslatedRobots } = buildUntranslatedEntityMeta(path, locale);
  // MEH-2101: pre-streaming, so this yields a REAL 404 status. A page-level
  // notFound() alone streams 200 + 404 UI, because the shared
  // app/[locale]/loading.js boundary flushed the shell first (until MEH-2109;
  // a page-level notFound() now answers 404 too) — bots would
  // keep crawling a soft 404. (MEH-1045 established this on the slug route.)
  // Owner/admin preview (lib/owner-preview.js): the anonymous fetch cannot
  // see a pending item, so say nothing indexable and let the browser ask.
  if (!groupBuy && isOwnerPreview(await props.searchParams)) {
    return { title: t("title_fallback"), robots: { index: false, follow: false } };
  }
  if (!groupBuy) notFound();
  const entityName = groupBuy?.title || groupBuy?.name;

  if (!entityName) {
    // MEH-641: titleless entity treated as 404; SEO-worthless by design — see ticket for rationale.
    // MEH-476 followup: 404 paths should not be indexed even though they
    // still emit valid hreflang (so cross-locale 404s are linked).
    return {
      // MEH-2853: plain title — the layout template `%s | <brand>` adds the brand.
      title: t("title_fallback"),
      description: t("description_fallback"),
      robots: { index: false, follow: false },
      openGraph: {
        type: "article",
        locale: OG_LOCALE[locale],
        images: [siteOgImageUrl(locale)],
      },
      alternates,
    };
  }

  // MEH-4459: one clean line, cut on a word, as on events and businesses.
  const description = clampDescription(groupBuy?.description) || t("description_fallback");
  // MEH-2478 → MEH-2544: the business's first photo (producer_image_url), the
  // one the card and the page lead with; without one, the site's own image.
  const image = ogImage(groupBuy?.producer_image_url) || siteOgImageUrl(locale);

  return {
    // MEH-2853: plain title — the layout template `%s | <brand>` adds the brand.
    title: entityName,
    description,
    ...shareCardMetadata({ name: entityName, description, image, url: alternates.canonical, locale }),
    alternates,
    ...(untranslatedRobots ? { robots: untranslatedRobots } : {}),
  };
}

// MEH-2478: server-rendered Product + Offer + BreadcrumbList JSON-LD — same
// pattern as events/[id]/page.js EventJsonLd.
function GroupBuyJsonLd({ groupBuy, locale }) {
  const jsonLd = buildGroupBuyJsonLd(groupBuy, locale);
  if (!jsonLd) return null;
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
    />
  );
}

export default async function GroupBuyDetailPage(props) {
  const params = await props.params;
  // Same request as generateMetadata (revalidate:60 dedupes it), which already
  // 404s a missing group buy; belt-and-braces for the body.
  const groupBuy = await getGroupBuy(params.id);
  // Owner/admin preview (lib/owner-preview.js): render the client, which asks
  // again with the user's token; the backend decides whether she may see it.
  const preview = !groupBuy && isOwnerPreview(await props.searchParams);
  if (!groupBuy && !preview) notFound();
  const producer = await getGroupBuyProducer(groupBuy?.producer_id);
  return (
    <>
      {groupBuy && <GroupBuyJsonLd groupBuy={groupBuy} locale={params.locale} />}
      {/* key: a client-side move to another group starts from its own data. */}
      <GroupBuyDetailClient key={params.id} id={params.id} initialGroupBuy={groupBuy} initialProducer={producer} />
    </>
  );
}
