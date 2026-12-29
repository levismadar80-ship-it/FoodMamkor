// @ts-check
import { isOwnerPreview } from "@/lib/owner-preview";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import EventDetailClient from "./EventDetailClient";
import { EventMetadataSchema } from "@/lib/schemas"; // MEH-1885: minimal metadata contract
import { fetchSsrEntity } from "@/lib/ssr-entity-fetch";
import { buildUntranslatedEntityMeta, buildEntityTitle, OG_LOCALE } from "@/lib/i18n-seo";
import { buildEventJsonLd, serializeJsonLd, buildEventMetaText, ogImage } from "@/lib/seo"; // MEH-1062: Event + Breadcrumb JSON-LD
import { brandNameFor } from "@/lib/constants";
import { siteOgImageUrl } from "@/lib/og-site-image";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// MEH-476 PR 3b2: server wrapper for the originally-client /events/[id] page.
// Client Components cannot export generateMetadata; the actual UI lives in
// EventDetailClient.jsx. MEH-3199: the server fetch now also feeds the body
// (`initialEvent`), so the first HTML carries the event; the client refetches
// with the viewer's token on top. If the metadata fetch fails or
// returns no event, fall back to seo.event.title_fallback so we still
// emit valid hreflang/canonical.
// MEH-1885: safeParse + Sentry + render the raw payload. Failure behaviour is
// decided in docs/audits/producer-detail-page-validation.md §6, with MEH-2101's
// three-way table: 404 → notFound(), any other failure throws (5xx), a bad
// payload still renders. Shared: lib/ssr-entity-fetch.js (MEH-3465).
const ROUTE = "/[locale]/events/[id]";

function getEvent(id) {
  // MEH-3465: the three-way fetch (null = missing, throw = unavailable) and
  // its reporting live in lib/ssr-entity-fetch.js, shared by four pages.
  return fetchSsrEntity({ path: "/events", id, route: ROUTE, noun: "event", schema: EventMetadataSchema });
}

export async function generateMetadata(props) {
  const params = await props.params;
  const { id, locale } = params;
  const [event, t] = await Promise.all([
    getEvent(id),
    getTranslations({ locale, namespace: "seo.event" }),
  ]);
  const path = `/events/${id}`;
  // MEH-3638: Hebrew-only main content — no hreflang pair, /en is noindex.
  const { alternates, robots: untranslatedRobots } = buildUntranslatedEntityMeta(path, locale);
  // MEH-2101: pre-streaming, so this yields a REAL 404 status. A page-level
  // notFound() alone streams 200 + 404 UI, because the shared
  // app/[locale]/loading.js boundary flushes the shell first — bots would
  // keep crawling a soft 404. (MEH-1045 established this on the slug route.)
  // MEH-2109: that loading.js is gone; a page-level notFound() now answers a
  // real 404 as well (local build, 03/12). The early call stays: it is cheaper.
  // Owner/admin preview (lib/owner-preview.js): the anonymous fetch cannot see
  // an event of a business not yet approved; the browser asks with her token.
  if (!event && isOwnerPreview(await props.searchParams)) {
    return { title: t("title_fallback"), robots: { index: false, follow: false } };
  }
  if (!event) notFound();
  const entityName = event?.title;

  if (!entityName) {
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

  // MEH-3459: the same picture the card and the page cover show — the event's
  // photo, else its owner's first photo (MEH-2546), else the site image.
  const cover = event?.image_url || event?.owner_image_url;
  // The 1200x630 copy, so a chat app fetches a small file (MEH-4190).
  const shareImage = [ogImage(cover) || siteOgImageUrl(locale)];

  // MEH-4459: one clean line, cut on a word (the owner's text kept its line
  // breaks and was cut mid-word in the snippet).
  // MEH-4605: the title and description carry the event's date — a weekly
  // repeat (MEH-4082) is one event per week with the same title and text.
  const { title, description } = buildEventMetaText(event, locale, t("description_fallback"));

  return {
    // MEH-2853: plain title — the layout template `%s | <brand>` adds the brand.
    title,
    description,
    openGraph: {
      type: "article",
      // MEH-1060 (SEO-15): add og:url (self canonical) + siteName, mirroring the
      // producer-page precedent (lib/seo.js buildProducerMetadata).
      url: alternates.canonical,
      siteName: brandNameFor(locale),
      locale: OG_LOCALE[locale],
      images: shareImage,
    },
    // MEH-1062 (SEO-05): entity-specific Twitter/X card reusing the event's
    // own image + title instead of the layout's generic site card.
    twitter: {
      card: "summary_large_image",
      title: buildEntityTitle(title, locale),
      description,
      images: shareImage,
    },
    alternates,
    ...(untranslatedRobots ? { robots: untranslatedRobots } : {}),
  };
}

// MEH-1062: server-rendered Event + BreadcrumbList JSON-LD. The event is
// fetched here for the schema (the client still fetches independently for its
// interactive state) — same double-fetch pattern as the producer route
// (producer/[id]/page.js:61-70); revalidate:60 caches within the window.
function EventJsonLd({ event, locale }) {
  const jsonLd = buildEventJsonLd(event, locale);
  if (!jsonLd) return null;
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
    />
  );
}

export default async function EventDetailPage(props) {
  const params = await props.params;
  const event = await getEvent(params.id);
  // generateMetadata already 404s this case; belt-and-braces for the body.
  // MEH-4316: an owner/admin preview renders the client, which asks again.
  if (!event && !isOwnerPreview(await props.searchParams)) notFound();
  return (
    <>
      {event && <EventJsonLd event={event} locale={params.locale} />}
      {/* key: a client-side move to another event starts from its own data. */}
      <EventDetailClient key={event?.id ?? params.id} initialEvent={event} />
    </>
  );
}
