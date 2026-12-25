// @ts-check
/**
 * Module:   organizers/[slug]/page
 * Purpose:  The public page of a markets / events organizer (kind='organizer',
 *           ADR-036): who they are, how to reach them, and their upcoming
 *           events. The only public surface an organizer has besides the
 *           events themselves.
 * Touches:  GET /organizers/{slug} (server fetch, revalidate 60).
 * Does NOT: render a business page — no products, categories, delivery,
 *           badges or reviews (those live on /producer/{id} and /{slug}, which
 *           404 an organizer since MEH-2459). Never listed under /producers.
 * Related:  app/[locale]/[slug]/page.js (the business twin whose fetch / 404 /
 *           metadata contract this mirrors), backend/app/routers/organizers.py.
 * History:  MEH-3348 (JSON-LD); MEH-2461 (creation; review #3712: Rule 19 probe, safe links,
 *           setRequestLocale); MEH-2475 (owner story, preferred channel first,
 *           email / WhatsApp group / order form, founding year); MEH-2547
 *           (cover + avatar masthead, EventEntryRow rows); MEH-3341 (all photos
 *           through the shared Lightbox, GalleryViewAllButton); MEH-3459
 *           (contact = the business page's ContactCard, not its own pills).
 */
import { notFound } from "next/navigation";
import * as Sentry from "@sentry/nextjs";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { API_URL } from "@/lib/env";
import { serverFetch } from "@/lib/server-fetch";
import { buildAlternates, buildUntranslatedEntityMeta, buildEntityTitle, OG_LOCALE } from "@/lib/i18n-seo";
import { isSlugShaped, decodeSlugParam } from "@/lib/slug";
import { brandNameFor } from "@/lib/constants";
import { optimizeCloudinary } from "@/lib/cloudinary";
import { toEventEntry } from "@/lib/event-entry";
import EventEntryRow from "@/components/EventEntryRow";
import { Link } from "@/i18n/navigation";
import { buttonLook } from "@/components/ui/button-look";
import { OrganizerPageSchema } from "@/lib/schemas";
// MEH-3459: the business page's contact card — primary button + the round
// channel icons — instead of this page's own button-and-pills copy.
import { contactHref } from "@/lib/contact-method";
import ContactCard from "@/app/[locale]/producer/[id]/components/ContactCard";
import ShareButton from "@/components/ShareButton";
import GalleryViewAllButton from "@/components/GalleryViewAllButton";
import OwnerCard from "@/app/[locale]/producer/[id]/components/OwnerCard";
import SectionHeading from "@/components/ui/SectionHeading";
import Avatar, { avatarInitial } from "@/components/ui/Avatar";
import { siteOgImageUrl } from "@/lib/og-site-image";
import { buildOrganizerJsonLd, serializeJsonLd, clampDescription, joinSentences, ogImage } from "@/lib/seo"; // MEH-3348
import { cityLabelFor } from "@/lib/city-label-server";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;
import PageTitle from "@/components/ui/PageTitle";
import { hebrewLang } from "@/lib/hebrew-lang";

const ROUTE = "/[locale]/organizers/[slug]";
// MEH-4605: the cover's delivered width and its 16:9 height.
const COVER_W = 1100;
const COVER_H = Math.round((COVER_W * 9) / 16);

// REUSES: app/[locale]/[slug]/page.js:25 (MEH-1754) — `null` means ONE thing,
// "no such public organizer". Every other failure throws to error.js, so a
// backend wobble is a 5xx (retry later), never a de-indexing 404.
async function getOrganizer(slug) {
  if (!isSlugShaped(slug)) return null;
  const url = `${API_URL}/organizers/${encodeURIComponent(slug)}`;
  const res = await serverFetch(url, { next: { revalidate: 60 } });
  if (res.status === 404) return null;
  if (!res.ok) {
    /** @type {Error & { status?: number, slug?: string }} */
    const err = new Error(
      `organizer lookup failed: ${res.status} ${res.statusText} (slug=${slug})`,
    );
    err.status = res.status;
    err.slug = slug;
    throw err;
  }
  const data = await res.json();
  // REUSES: app/[locale]/events/[id]/page.js (MEH-1885) — Rule 19 as a probe:
  // a contract break is reported, and the raw payload still renders (never
  // `parsed.data`, never a throw or notFound()).
  const parsed = OrganizerPageSchema.safeParse(data);
  if (!parsed.success) {
    Sentry.captureMessage("SSR payload failed schema validation", {
      level: "warning",
      extra: { route: ROUTE, slug, issues: parsed.error.issues },
    });
  }
  return data;
}

export async function generateMetadata(props) {
  const { slug: rawSlug, locale } = await props.params;
  const slug = decodeSlugParam(rawSlug); // MEH-3340 — the MEH-2534 fix, organizer twin
  if (!isSlugShaped(slug)) notFound();
  const organizer = await getOrganizer(slug);
  // the URL as requested (still encoded) — same as app/[locale]/[slug]/page.js
  // MEH-3638: Hebrew-only main content — no hreflang pair, /en is noindex.
  const { alternates, robots: untranslatedRobots } = buildUntranslatedEntityMeta(`/organizers/${rawSlug}`, locale);
  if (!organizer) {
    return {
      title: { absolute: buildEntityTitle(null, locale) },
      robots: { index: false, follow: false },
      alternates,
    };
  }
  // MEH-3381 (rulings 17/11 §א3): no description at all used to leave the
  // layout's site-wide default here — a page about this organizer describing
  // the whole site. The fallback names the organizer instead.
  const t = await getTranslations({ locale, namespace: "organizers.page" });
  // MEH-4459: tagline and description together, as on a business page, cut
  // on a word. The tagline alone left ~90 characters.
  const ownText = joinSentences([organizer.short_description, organizer.description]);
  const description =
    clampDescription(ownText) || t("meta_description_fallback", { name: organizer.name });
  // MEH-2590: site image when none (an omitted key is not inherited).
  const shareImage = [ogImage(organizer.images?.[0]) || siteOgImageUrl(locale)];
  return {
    // MEH-2853: plain title — the layout template `%s | <brand>` adds the brand.
    title: organizer.name,
    description,
    openGraph: {
      // MEH-2594: url/type/siteName, as on the event and business pages.
      type: "website",
      title: organizer.name,
      description,
      url: alternates.canonical,
      siteName: brandNameFor(locale),
      locale: OG_LOCALE[locale],
      images: shareImage,
    },
    // Without its own block X shows the layout's site card (MEH-1062).
    twitter: { card: "summary_large_image", title: buildEntityTitle(organizer.name, locale), description, images: shareImage },
    alternates,
    ...(untranslatedRobots ? { robots: untranslatedRobots } : {}),
  };
}

// MEH-3459: ContactCard draws its white frame even with nothing inside, so
// the page asks first — 0 filled channels = no card at all.
const CHANNEL_KEYS = ["whatsapp", "phone", "email", "instagram", "website", "facebook", "tiktok", "whatsapp_group", "external_order"];
function hasAnyChannel(organizer) {
  return CHANNEL_KEYS.some((key) => contactHref(key, organizer));
}

export default async function OrganizerPage(props) {
  const { slug: rawSlug, locale } = await props.params;
  const slug = decodeSlugParam(rawSlug); // MEH-3340 — the MEH-2534 fix, organizer twin
  setRequestLocale(locale);
  const organizer = await getOrganizer(slug);
  if (!organizer) notFound();
  const t = await getTranslations({ locale, namespace: "organizers.page" });
  const tList = await getTranslations({ locale, namespace: "events.list" });
  const tDetail = await getTranslations({ locale, namespace: "events.detail" });
  const events = organizer.upcoming_events || [];
  const image = organizer.images?.[0];
  const initial = avatarInitial(organizer.name, "");
  // MEH-3018: the canonical URL, built on the server, so the share button
  // carries the same value in the HTML and after hydration.
  const pageUrl = buildAlternates(`/organizers/${rawSlug}`, locale).canonical;
  const jsonLd = buildOrganizerJsonLd(organizer, locale);

  return (
    <>
      {/* MEH-3348: Organization + BreadcrumbList. Outside the page wrapper so the
          space-y-8 sibling rule does not push the masthead down. */}
      {jsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
        />
      )}
    <div className="max-w-3xl mx-auto pb-10 space-y-8" data-testid="organizer-page">
      {/* MEH-2547: a masthead, the organizer's first photo as a cover and a
          round initial overlapping its edge (Meetup, Luma). 24/12/2026: with
          no photo there is no band (it read as a cover that failed to load);
          the initial and the share button share a plain row. */}
      <header>
        {image ? (
          <div className="relative md:px-4 md:pt-6">
            {/* eslint-disable-next-line @next/next/no-img-element -- Cloudinary URL, sized by the helper */}
            <img
              src={optimizeCloudinary(image, { aspectRatio: "16:9", width: COVER_W })}
              // MEH-4605: the delivered size (16:9 at COVER_W). The classes
              // below still set the drawn size; the attributes give the box
              // its shape before the file arrives, as every other <img> has.
              width={COVER_W}
              height={COVER_H}
              alt="" // decorative: the h1 below names the organizer (review #3812)
              data-testid="organizer-cover"
              className="w-full h-[170px] md:h-[320px] object-cover md:rounded-xl bg-border"
            />
            {/* MEH-3018: share, where the recipe and business pages put it: the
                white circle in the cover's inline-END corner (MEH-2671). */}
            <div className="absolute top-3 end-3 md:top-9 md:end-7 z-10">
              <ShareButton
                variant="overlay"
                subject="organizer"
                url={pageUrl}
                title={organizer.name}
                description={organizer.short_description || organizer.description}
                city={organizer.city}
              />
            </div>
            {/* MEH-3341: every photo the organizer uploaded, through the
                business page's Lightbox: a pill in the cover's bottom inline-END
                corner (the avatar holds the start corner). Renders nothing for
                0 or 1 photos. */}
            <GalleryViewAllButton
              images={organizer.images}
              className="absolute bottom-3 end-3 md:end-7 z-10"
            />
            {initial && (
              // MEH-3461: the shared Avatar (was a hand-drawn circle).
              <Avatar
                name={organizer.name}
                fallback=""
                size={80}
                aria-hidden="true"
                data-testid="organizer-avatar"
                className="absolute -bottom-10 start-4 md:start-14 ring-4 ring-background"
                letterClassName="font-headline-md text-3xl font-bold"
              />
            )}
          </div>
        ) : (
          <div className="flex items-center gap-3 px-4 pt-6 md:px-14" data-testid="organizer-plain-top">
            {initial && (
              <Avatar
                name={organizer.name}
                fallback=""
                size={80}
                aria-hidden="true"
                data-testid="organizer-avatar"
                letterClassName="font-headline-md text-3xl font-bold"
              />
            )}
            <div className="ms-auto">
              <ShareButton
                variant="overlay"
                subject="organizer"
                url={pageUrl}
                title={organizer.name}
                description={organizer.short_description || organizer.description}
                city={organizer.city}
              />
            </div>
          </div>
        )}
        <div className={`px-4 space-y-4 md:px-14 ${image ? "pt-14" : "pt-4"}`}>
          <PageTitle kind="page" lang={hebrewLang(organizer.name)}>{organizer.name}</PageTitle>
          {(organizer.city || organizer.established_year) && (
            <p className="text-sm text-fg-muted">
              {cityLabelFor(locale, organizer.city)}
              {organizer.city && organizer.established_year ? " · " : null}
              {/* MEH-2475: the quiet «since» line, as on a business masthead
                  (ProducerHeader established-year). Absent when unset. */}
              {organizer.established_year ? (
                <span data-testid="organizer-since">
                  {t("since_prefix")}{" "}
                  <span dir="ltr" className="numeric">{organizer.established_year}</span>
                </span>
              ) : null}
            </p>
          )}
          {organizer.description && (
            <p className="max-w-read text-base leading-relaxed text-text whitespace-pre-line" lang={hebrewLang(organizer.description)}>
              {organizer.description}
            </p>
          )}
          {/* MEH-3459: the same card as the business page (MEH-2475 order:
              the preferred channel is the big button, the rest are the
              named circles). No ready-made questions — they ask about a
              business's delivery and ordering. Renders nothing visible when
              the organizer filled no channel. */}
          {hasAnyChannel(organizer) && <ContactCard producer={organizer} />}
        </div>
      </header>

      <div className="px-4 md:px-14 space-y-8">
        <section aria-labelledby="organizer-events-heading" className="space-y-3">
          <SectionHeading id="organizer-events-heading" size="content">
            {t("events_heading")}
          </SectionHeading>
          {events.length === 0 ? (
            // 24/12/2026: a next step under the line, not a dead end.
            <div data-testid="organizer-events-empty">
              <p className="text-fg-muted">{t("empty")}</p>
              <Link href="/events" className={`${buttonLook("outlined", "sm")} mt-3`}>
                {tDetail("all_events")}
              </Link>
            </div>
          ) : (
            // MEH-2547: the same date-rail row as /events and the home preview.
            // The «who» line is dropped here — every row is this organizer's.
            // MEH-3892: a row with no photo shows one of the organizer's other
            // photos (the first is the cover above), not a category icon. The
            // API picks it per event (owner_image_url), so the event page
            // opens on the same photo.
            <ul className="border-t border-border" data-testid="organizer-events">
              {events.map((ev) => toEventEntry({ ...ev, producer_name: null }, "events", tList)).map((entry) => (
                <li key={entry.id} data-testid="organizer-event">
                  <EventEntryRow
                    entry={entry}
                    freeLabel={tList("free")}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
        {/* MEH-2475: the person behind the events — the business page's
            OwnerCard (data-gated: renders nothing without a name, bio or
            photo), under the organizer's own heading. MEH-2547: after the
            events, which are what a visitor came for. */}
        <OwnerCard producer={organizer} heading={t("owner_heading")} />
      </div>
    </div>
    </>
  );
}
