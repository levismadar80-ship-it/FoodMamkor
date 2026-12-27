// @ts-check
import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Clock, MapPin, Star, StarOfDavid } from "@phosphor-icons/react";

import AlertPrefsPanel from "@/components/AlertPrefsPanel";
import BadgeRow from "@/components/BadgeRow";
import FavoriteButton from "@/components/FavoriteButton";
import { GoogleRatingChip, GoogleRatingChipSlot, useGoogleRatingState } from "@/components/GoogleRatingLine";
import KashrutBadgeStrip from "@/components/KashrutBadgeStrip";
import { SupervisedBy, SupervisionSentence } from "@/components/KashrutSupervision"; // MEH-4467
import OfferBadge from "@/components/OfferBadge";
import ProducerUpdatesButton from "@/components/ProducerUpdatesButton";
import ShareButton from "@/components/ShareButton";
import { usePreviewMode } from "@/lib/preview-mode"; // MEH-2916
import { useAuth } from "@/lib/auth-context";
import { useBackClosesBelow } from "@/lib/use-back-closes";
import { watchFavorited } from "@/lib/watch-favorited";
import { allBadges, isKashrutCurrent } from "@/lib/badges";
import { getOrderWindowStatus } from "@/lib/order-window-status";
import { useUserLocation } from "@/lib/user-location";
import { approxKm, haversineKm } from "@/lib/distance";
import { primaryPoint, producerPoints } from "@/lib/producer-points";
import { parseHasLocation } from "../lib/info-rows";
import { getOpeningSoonDate, getVacationReturnDate } from "../lib/producer-format";
import { categoryHref } from "@/lib/region-pages"; // MEH-4605
import { israelToday } from "@/lib/israel-date";
import { resolveCategoryGlyph, styleForProducer } from "@/lib/category-registry";
// MEH-3076: the category name follows the locale (category_names.<slug>).
import { categoryLabel } from "@/lib/category-label";
// MEH-1546: the meta-line status is the page's ONLY order-status element, so
// order_window feeds THAT branch rather than adding a second line — see
// lib/order-status.js for the precedence and the contradiction it avoids.
// (Copy itself lives in messages/{he,en}.json; comments stay English per
// docs/CLAUDE-REVIEW.md rule 5.)
import { orderStatusLabel, resolveHeaderStatus, statusTagTone } from "../lib/order-status";
import { publicConfirmedDays } from "@/lib/availability-confirmed";
import { takesSiteOrdersFirst } from "@/components/public/OrderBar"; // MEH-3961
import { useNow } from "@/lib/use-israel-today";
import SERVER from "@/lib/server-constants.json";
import FactLine from "@/components/ui/FactLine";
import PageTitle from "@/components/ui/PageTitle";
import { useCityLabel } from "@/lib/place-names-context";
import { hebrewLang } from "@/lib/hebrew-lang";
import { catInk } from "@/lib/category-ink";
import { languageOf } from "@/i18n/languages";

// Google answers with a rating only from this many reviews (backend
// google_rating.MIN_REVIEWS, read — never copied). Load jumps 04/12.
const GOOGLE_MIN_REVIEWS = SERVER.google_min_reviews;

// MEH-2592: the kosher chip — outlined, on the card surface, 13px text-text so
// it reads as a fact tag next to the tinted status tag, never as a second
// status (no tint, no dot, no colour of its own).
const KOSHER_CHIP =
  "inline-flex min-h-[28px] items-center rounded-full border border-border bg-surface-card px-2.5 py-0.5 text-sm text-text";

// The category's own glyph + colour from lib/category-registry (the same pair
// as its map pin), 16px, before the category name. An unknown or renamed
// category resolves to the registry fallback → render nothing rather than a
// green Leaf (CategorySelector's policy, MEH-2163). `styleForProducer`
// validates the hex, so the inline colour is safe to interpolate.
function CategoryGlyph({ category }) {
  const { glyph: Glyph, isFallback } = resolveCategoryGlyph(category);
  if (isFallback) return null;
  // textColor: the readable tint where the pin colour is too light on cream.
  const style = styleForProducer({ categories: [category] });
  const color = style.textColor ?? style.color;
  return (
    <Glyph
      size={16}
      weight="regular"
      className="cat-ink"
      style={catInk(color)}
      aria-hidden="true"
      data-testid="producer-header-category-glyph"
    />
  );
}

/**
 * Main-column header block for the producer detail page.
 *
 * MEH-1334 (Quiet Direction v3): restructured from the ~9-element stack to 4
 * visual groups — [name + single ✓ seal] · [one-liner] · [rating | "חדש"] ·
 * [meta line with the page's ONLY status + one quiet kosher line] — plus the
 * quiet actions row (שמירה · מעקב · desktop שיתוף) and the restyled
 * pull-quote. Removed per decision 4: premium chip, favorites count,
 * TrustBadge, secondary-category chips, grass_fed/delivery highlight chips,
 * contact_name line (relocated to OwnerCard). Kept: declared explainer
 * (ADR-022 gate 1); the full_this_week banner left in MEH-2759. The
 * vacation banner was removed in chunk 3 — it repeated the return date the
 * meta status owns.
 *
 * The 3-state order status lives HERE and only here (one green per page —
 * revision-2 #2): open = primary, closed = muted, vacation = gold-deep
 * (docs/DESIGN.md «Contrast targets»).
 *
 * Sits inside the main column of the two-column grid in ProducerDetail.jsx —
 * breadcrumb, gallery, and mobile tab bar live OUTSIDE the grid.
 */
export default function ProducerHeader({
  producer,
  isVacation,
  primaryCategory,
  primaryCategoryHref = null,
  hasImages = true,
  shareUrl,
  alertsOpen = false,
  onOpenAlerts,
  onCloseAlerts,
  panelKey = 0,
  onUpdatesChanged,
  updatesSignal,
}) {
  const isPreview = usePreviewMode(); // MEH-2916
  const now = useNow(); // MEH-3987: never the clock in a component body
  const t = useTranslations();
  const supervision = producer.kashrut_supervision; // MEH-4467: null when nobody supervises
  const cityLabel = useCityLabel();
  const locale = useLocale();
  // MEH-3033: cached visitor location only — this page never asks for one.
  const userLoc = useUserLocation();

  // MEH-1609 built the page's only AlertPrefsPanel mount here, reached by an
  // alerts_reentry bell in the actions row. MEH-1693 keeps the MOUNT (its
  // position — normal flow, outside the lg:absolute-pinned row — is what makes
  // the panel survivable) and retires the bell: the panel now opens from the
  // save itself, which is the moment the ask belongs to.
  //
  // `alertsOpen` is owned by ProducerDetail, not here, because the mobile heart
  // that opens it lives on the hero (ImageGallery) — a SIBLING of this
  // component, so the page is their only common ancestor. Favorited state is
  // still read locally from the shared favorites-cache (MEH-1325), the same
  // source both hearts write, so this gate stays correct no matter which one
  // the visitor tapped.
  const { user } = useAuth();
  const [favorited, setFavorited] = useState(false);
  // Signed out: nothing is favorited. Reset during render, not in the watch
  // effect (MEH-4467, react-hooks/set-state-in-effect; SaveButton does the same).
  if (!user && favorited) setFavorited(false);

  useEffect(() => {
    if (!user) return undefined;
    return watchFavorited(producer.id, setFavorited);
  }, [user, producer.id]);

  // Un-favoriting while the panel is open must not leave `alertsOpen` armed —
  // otherwise re-saving the business would silently re-open the panel. The
  // state moved to the page (MEH-1693) but the guard stays here, because this
  // is where the cache subscription lives; it fires for an un-save from EITHER
  // heart, and from a card heart on another surface in the same session.
  useEffect(() => {
    if (!favorited) onCloseAlerts?.();
  }, [favorited, onCloseAlerts]);

  const showAlerts = Boolean(favorited && user);

  // MEH-2770: a floating panel needs a way out that an in-flow one did not —
  // the same Esc + outside-click contract as the /favorites bell panel
  // (MEH-1359). Esc hands focus back to whatever opened the panel. A tap on
  // the bell itself counts as outside: the bell is a toggle and keeps its own
  // click (it re-opens the panel when updates go on without a channel).
  const alertsPanelRef = useRef(null);
  const alertsOpener = useRef(null);
  const panelVisible = showAlerts && alertsOpen;
  useEffect(() => {
    if (!panelVisible) return undefined;
    alertsOpener.current = document.activeElement;
    const handleDown = (e) => {
      if (!alertsPanelRef.current?.contains(e.target)) onCloseAlerts?.();
    };
    const handleKey = (e) => {
      if (e.key !== "Escape") return;
      onCloseAlerts?.();
      alertsOpener.current?.focus?.();
    };
    document.addEventListener("mousedown", handleDown);
    // No touchstart: a swipe back that starts on the scrim closed the panel
    // before the phone's Back arrived, and Back then left the page. A tap
    // still sends mousedown, as for ui/Popover.
    window.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleDown);
      window.removeEventListener("keydown", handleKey);
    };
  }, [panelVisible, onCloseAlerts]);

  // MEH-4467: below lg the panel is a sheet over a dimmed page, so the phone's
  // Back closes it. From lg it is a menu under its button.
  useBackClosesBelow(1024, panelVisible, onCloseAlerts);

  // MEH-2759: «עמוס השבוע» no longer closes the page — the availability
  // choice is pause-only, so the status is vacation or the order window.
  const vacationDate = getVacationReturnDate(producer, locale);

  // MEH-1546: order_window status is time-derived. It reads `now` from
  // useNow (above), so the server render and the hydration agree (the page's
  // render moment), and the visitor's clock takes over right after. Until the
  // MEH-4452 follow-up it waited for mount and drew the line after the paint.
  // MEH-2264: today's special_hours override (if any) wins over the weekly day.
  const orderStatus = getOrderWindowStatus(producer.order_window, now, producer.special_hours);
  // MEH-4052: null = the always-open default, which renders no line at all.
  // MEH-3961: the same test that puts «להזמנה» at the top of the page.
  const status = resolveHeaderStatus({
    isVacation,
    orderStatus,
    takesSiteOrders: takesSiteOrdersFirst(producer),
    // MEH-4571: «נפתח ב־…» until the opening day (useNow → same on server and hydration).
    openingDate: getOpeningSoonDate(producer, locale, israelToday(now)),
  });
  const confirmedDays = publicConfirmedDays(producer.availability_confirmed_at, now); // MEH-2697
  const statusLabel =
    status?.branch === "vacation"
      ? vacationDate
        ? t("producer.detail.header.status.vacation", { date: vacationDate })
        : t("producer.detail.header.status.vacation_no_date")
      : orderStatusLabel(status, t);

  // Single verified seal next to the name — every other earned badge left the
  // header (MEH-1334 decision 4). hideKeys derives from the live badge set so
  // a future lib/badges key can't sneak back in. Imageless profiles anchor the
  // seal in the Tinted Masthead (MEH-1168 P2), so it hides here too.
  // MEH-4339 (Sapir 06/12): the one exception is «עסק של מילואימניקים». It
  // moved here from «אודות» (MEH-2693), beside the name, the way Airbnb puts
  // Superhost and Etsy puts Star Seller next to the host / shop name. It shows
  // with or without photos; tapping it opens its «לפי הצהרת בית העסק…» note.
  const badgeHideKeys = allBadges(producer, now)
    .map((b) => b.key)
    .filter((k) => k !== "reservist_owned" && (hasImages ? k !== "verified" : true));

  // The facts line, as an array so the «·» separators fall only BETWEEN
  // present facts (0 / 1 / many — no leading or trailing dot in any cell).
  // At zero reviews the rating slot is simply absent (Sapir, 30/10): Wolt,
  // Booking and Airbnb show nothing in the rating's place until a review
  // exists, and a line announcing the absence only underlined it. The
  // MEH-1411 «אין ביקורות עדיין» pill (MEH-1746 wording) is retired with it;
  // the jump bar still leads to the reviews section.
  // MEH-4050: ONE rating at the top — the one backed by more reviews (Sapir
  // 30/11: «ללקוחות יש הרבה יותר ביקורות מגוגל»). When Google's count is the
  // larger, its chip sits right under the one-liner and our own rating leaves
  // the facts line (our reviews stay in the reviews area, under the Google
  // card); when ours is the larger, our rating leads as before and Google
  // stays in that card. Same request as the card — useGoogleRating shares it.
  const { rating: googleRating, pending: googlePending } = useGoogleRatingState(
    producer.google_place_id ? producer.id : null,
  );
  const googleLeads =
    googleRating !== null && Number(googleRating.user_rating_count) > Number(producer.reviews_count || 0);
  const facts = [];
  if (producer.reviews_count > 0 && !googleLeads) {
    facts.push(
      // eslint-disable-next-line design-system/no-html-anchor -- in-page anchor to #reviews, stays <a> (ui/ExternalLink doc)
      <a
        key="rating"
        href="#reviews"
        // MEH-1249 chunk 8: the rating anchor's twin — ReviewExcerpt's
        // pull-quote — is ALSO an `a[href="#reviews"]` inside this header, so
        // an href selector resolves to two elements; the id keeps them apart.
        data-testid="trust-strip-rating"
        className="relative after:absolute after:-inset-x-1 after:-inset-y-2 after:content-[''] inline-flex items-center gap-1.5 rounded text-text hover:text-primary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary transition-colors"
      >
        <Star size={18} weight="fill" className="text-accent" aria-hidden="true" />
        <span className="numeric font-headline-md text-lg font-bold" dir="ltr">
          {Number(producer.avg_rating).toFixed(1)}
        </span>
        <span className="text-sm text-muted underline underline-offset-4">
          {t("producer.detail.header.review_count", { count: producer.reviews_count })}
        </span>
        {/* MEH-1048 a11y: sr-only nav hint so AT users hear the link scrolls to reviews */}
        <span className="sr-only">{t("producer.detail.header.review_excerpt_aria")}</span>
      </a>,
    );
  }
  if (primaryCategory) {
    facts.push(
      <Link
        key="category"
        // MEH-4605: ProducerDetail passes the breadcrumb's own target.
        href={primaryCategoryHref ?? categoryHref(primaryCategory, null)}
        className="group tap-area inline-flex min-h-[24px] items-center gap-1 font-medium text-text hover:text-primary focus-visible:text-primary transition"
        data-testid="producer-header-category-link"
      >
        <CategoryGlyph category={primaryCategory} />
        {/* MEH-2831: a phone has no hover, so the name carries a permanent
            subtle underline (the «3 ביקורות» cue beside it); hover/focus
            strengthens it to primary. The glyph stays un-underlined. */}
        <span
          data-testid="producer-header-category-name"
          className="underline decoration-text/35 decoration-[1.5px] underline-offset-[5px] group-hover:decoration-primary group-focus-visible:decoration-primary"
        >
          {categoryLabel(t, primaryCategory)}
        </span>
      </Link>,
    );
  }
  // MEH-1694 (Sapir's option ב, 13/11): the city is the way in to directions,
  // as on Google's place card — it links to «הגעה ומיקום», where the Waze /
  // Google buttons live (MiniMap). Only when that section renders (the same
  // gate ProducerSections + section-nav read), else it would point at nothing.
  // Same quiet underline as the category beside it (MEH-2831). No new copy:
  // the accessible name is the city + the section's existing title.
  if (producer.city) {
    facts.push(
      parseHasLocation(producer, primaryPoint(producer)) ? (
        // eslint-disable-next-line design-system/no-html-anchor -- in-page anchor to #section-location, stays <a> (ui/ExternalLink doc)
        <a
          key="city"
          href="#section-location"
          data-testid="producer-header-city-link"
          aria-label={`${cityLabel(producer.city)} · ${t("producer.detail.sections.location")}`}
          className="group tap-area inline-flex min-h-[24px] items-center gap-1 text-text hover:text-primary focus-visible:text-primary transition"
        >
          <MapPin size={14} aria-hidden="true" className="shrink-0" />
          <span className="underline decoration-text/35 decoration-[1.5px] underline-offset-[5px] group-hover:decoration-primary group-focus-visible:decoration-primary">
            {cityLabel(producer.city)}
          </span>
        </a>
      ) : (
        <span key="city">{cityLabel(producer.city)}</span>
      ),
    );
  }
  // MEH-3033 (Sapir chose א, 13/11): distance as its OWN fact after the city
  // (MEH-1694 turns the city into a link — never put this inside it). Same
  // label as the cards: nearest location row, approxKm +
  // producers.distance_approx, no «ממך»
  // (MEH-1307). REUSES: components/ProducerCard.jsx:354-363.
  // A delivery-only business (has_physical_location false) has no place to
  // be «כ-1 ק״מ» from — the page hides its location section for the same
  // reason (lib/info-rows.js parseHasLocation), so no distance either.
  const points = userLoc && producer.has_physical_location !== false ? producerPoints(producer) : [];
  const distanceKm =
    points.length > 0
      ? approxKm(Math.min(...points.map((pt) => haversineKm(userLoc.lat, userLoc.lng, pt.lat, pt.lng))))
      : null;
  const distanceLabel = distanceKm != null ? t("producers.distance_approx", { n: distanceKm }) : null;
  if (distanceLabel) {
    facts.push(
      <span key="distance" dir={languageOf(locale).dir} data-testid="producer-header-distance">
        {distanceLabel}
      </span>,
    );
  }
  // MEH-1541: quiet "מאז {שנה}" heritage fact — a veteran-business trust
  // signal in the magazine voice, NOT a badge (no icon / gold / border; the
  // single-green rule stays with the status tag). Year numerals dir="ltr".
  if (producer.established_year) {
    facts.push(
      <span key="since" className="text-fg-muted" data-testid="established-year">
        {t("producer.detail.header.since_prefix")}{" "}
        <span dir="ltr" className="numeric">
          {producer.established_year}
        </span>
      </span>,
    );
  }

  return (
    <div className="relative" data-testid="producer-header">
      {/* Group 1 — name + single ✓מאומתת seal (richer popover in BadgeRow),
          and the «עסק של מילואימניקים» pill when declared (MEH-4339).
          MEH-815: imageless profiles carry the h1 in the Tinted Masthead, so
          it is omitted here to keep the name singular. lg:pe-72 reserves the
          title row's inline-end for the absolutely-pinned actions row (pe-56
          until MEH-2562 added the third action, «קבלת עדכונים»). */}
      <div className="flex items-center flex-wrap gap-2 lg:pe-72">
        {hasImages && (
          <PageTitle kind="page" className="me-3" lang={hebrewLang(producer.name)}>
            {producer.name}
          </PageTitle>
        )}
        <BadgeRow producer={producer} hideKeys={badgeHideKeys} />
      </div>

      {/* Group 2 — one-liner. Imageless profiles have no h1 row here (the
          masthead owns it), so the one-liner is the header's FIRST line and
          must clear the absolutely-pinned desktop actions row itself —
          adversarial-review fix (imageless-desktop overlap). */}
      {producer.short_description && (
        // MEH-2596: a muted 17px deck under the name, not body text.
        <p className={`box-content max-w-read text-lg leading-relaxed text-fg-muted mt-2.5${hasImages ? "" : " lg:pe-72"}`} lang={hebrewLang(producer.short_description)}>
          <bdi>{producer.short_description}</bdi>
        </p>
      )}

      {/* MEH-4050: the Google Maps rating, in its own bordered chip right under
          the one-liner, where Airbnb / Google Maps put a rating (Sapir 30/11,
          layout 1). Visually set apart from our content (Places policy).
          Only while Google has more reviews than we do — see googleLeads.
          Imageless with no one-liner, it is the header's first line, so it
          clears the pinned desktop actions row like the one-liner does. */}
      {/* Load jumps 04/12: the rating comes from the browser after load
          (Places content is never stored or sent with the page), so while it
          is on its way the chip's line is held empty. Held only while our
          own count is under GOOGLE_MIN_REVIEWS: Google answers with a rating
          only from that many reviews, so then any rating it sends leads and
          fills the slot; only a 204 or an error closes it. */}
      {googleLeads ? (
        <GoogleRatingChip
          producerId={producer.id}
          className={!hasImages && !producer.short_description ? "lg:pe-72" : ""}
        />
      ) : (
        googlePending && Number(producer.reviews_count || 0) < GOOGLE_MIN_REVIEWS && <GoogleRatingChipSlot />
      )}

      {/* Groups 3+4 — ONE facts line, the status line, then a tags row
          (MEH-2592, 30/10/2026; replaces MEH-2403's "category · city" line —
          see docs/DESIGN.md § Quiet Direction v3). The Google Maps / Airbnb /
          Yelp shape: everything a reader scans before deciding sits on one
          muted line — «★ 4.8 · 12 ביקורות · [glyph] קטגוריה · עיר · מאז 1998»
          — the status keeps a line of its own, and the fact tags follow it.
          The rating keeps its #reviews anchor (MEH-1048); at zero reviews the
          slot is empty (see `facts` above). The category is the
          line's one tappable fact (Yelp/TripAdvisor make categories links), so
          it carries the registry glyph in the category's own colour
          (lib/category-registry — the same glyph + colour as its map pin)
          and darker text; an unknown category gets no glyph (same policy as
          CategorySelector — never a green Leaf that mis-signals produce).
          Rating decimal stays dir="ltr" + .numeric so RTL can't flip
          "4.8" → "8.4" (MEH-763). */}
      {facts.length > 0 && (
        // Each fact carries its dot in the 20px before it, and the line starts
        // 20px early inside a clipped box, so the dot shows only between two
        // facts on one line, never where the line breaks (MEH-4467).
        <div className="-mx-1 overflow-x-clip px-1">
        <p
          // Load jumps 04/12: our rating (text-lg, 28px) leaves this line
          // when the Google chip arrives and leads; with min-h-7 the line
          // keeps its height, so nothing under it moves (measured: 4px).
          className={`-ms-5 flex items-center flex-wrap gap-y-1 text-sm text-muted mt-3${
            producer.google_place_id && producer.reviews_count > 0 ? " min-h-7" : ""
          }`}
          data-testid="producer-header-meta"
        >
          {facts.map((fact) => (
            <span key={fact.key} className="relative inline-flex items-center ps-5 before:absolute before:start-2 before:opacity-60 before:content-['·']">
              {fact}
            </span>
          ))}
        </p>
        </div>
      )}

      {/* Status line — the status ALONE (Sapir, 30/10: a separate line, so a
          longer tags row never crowds it; this keeps MEH-2403's "status alone"
          half). It is the page's ONLY order-status element (MEH-1546:
          branch precedence in resolveHeaderStatus; order_window feeds it
          instead of adding a second line) and the page's one green. MEH-2596
          tag styling: dot + 10% tint of its own colour via color-mix on
          currentColor. MEH-4052 (Sapir 30/11): shown only when it says
          something — vacation, closed, or open until a time. The always-open
          default renders no line, like Wolt / Google Maps. */}
      {status && (
        <p className="mt-2.5 text-sm" data-testid="producer-header-status-line">
          <span
            className={`inline-flex items-start gap-1.5 rounded-xl px-2.5 py-0.5 font-semibold bg-[color-mix(in_srgb,currentColor_10%,transparent)] ${statusTagTone(status.tone)}`}
            data-testid={status.testid}
          >
            <span
              className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-current"
              aria-hidden="true"
            />
            {statusLabel}
          </span>
        </p>
      )}
      {/* MEH-4145: «מזמינים לפחות 3 ימים מראש», in the header and not in the delivery
          section: a business that only hands over by arrangement has no such
          section, and the buyer needs it before she writes. Server data, so it
          is in the first frame; not stated = no line. */}
      {producer.order_lead_days ? (
        <FactLine icon={Clock} className="mt-1.5 text-sm text-muted" data-testid="producer-header-order-lead">
          {t("producer.detail.header.order_lead", { days: producer.order_lead_days })}
        </FactLine>
      ) : null}
      {/* MEH-2697: «אושר ע״י בית העסק · לפני N ימים» under the status (the status is decided from the
          render moment, so it never arrives a frame later) — the
          Google Business Profile «updated by the business» line. Shown for
          30 days after the owner's «עדיין נכון»; the server already dropped
          a stamp that a self-ended vacation outdated. Server data + useNow,
          so it is in the first frame and never arrives late. */}
      {confirmedDays !== null && (
        <p className="mt-1.5 text-xs text-muted" data-testid="producer-header-availability-confirmed">
          {t("producer.detail.header.availability_confirmed", { days: confirmedDays })}
        </p>
      )}

      {/* MEH #2659: the active offer, right under the status (it used to sit
          above the delivery block, two scrolls down). Renders nothing when
          there is no live offer, so no gap. */}
      {producer.active_offer && (
        <OfferBadge offer={producer.active_offer} variant="line" className="mt-2" />
      )}

      {/* Tags row — the fact tags under the status: today the kosher chip,
          tomorrow whatever else earns a tag. Kosher renders ONCE and as ONE
          chip however many certificates it lists (up to 8 codes): a chip per
          certificate would crowd the row, one chip wraps inside itself. Badge
          codes via the quiet strip (owns the MEH-1260 expiry gate), else the
          generic label — gated on admin-verified kashrut only, never the
          free-text producer.kosher (MEH-986 ch3a, חוק איסור הונאה בכשרות).
          Absent from the DOM when there is nothing to tag (no empty gap). */}
      {(producer.kashrut_badges?.length > 0 || isKashrutCurrent(producer, now)) && (
        <div
          className="flex flex-wrap items-center gap-2 mt-2"
          data-testid="producer-header-tags"
        >
          {producer.kashrut_badges?.length > 0 ? (
            <KashrutBadgeStrip
              variant="quiet"
              className={KOSHER_CHIP}
              badges={producer.kashrut_badges}
              verified_at={producer.kashrut_verified_at}
              expires_at={producer.kashrut_expires_at}
              /* MEH-1672: badge codes only — the certificate itself is fetched
               through our proxy, so no Cloudinary URL reaches the client. */
              certs={producer.kashrut_certs}
              producerId={producer.id}
              kitchen={producer.kashrut_dairy} /* MEH-4379 */
              supervision={supervision}
            />
          ) : isKashrutCurrent(producer, now) ? (
            /* MEH-2518: same expiry gate as the strip — this line used to check
             kashrut_verified_at only, so a lapsed certificate still read «כשר». */
            <p className={`flex items-center gap-1.5 ${KOSHER_CHIP}`}>
              <StarOfDavid size={14} aria-hidden="true" />
              {t("producer.detail.header.attr.kosher")}
              {/* MEH-4379: the kitchen, same as the badge strip's quiet line. */}
              {["dairy", "meat", "parve"].includes(producer.kashrut_dairy) && (
                <span data-testid="kashrut-kitchen-mark">· {t(`kashrut.kitchen.${producer.kashrut_dairy}`)}</span>
              )}
              {supervision?.kosher_shown && <SupervisedBy supervision={supervision} />}
            </p>
          ) : null}
        </div>
      )}
      {supervision && !supervision.kosher_shown && <SupervisionSentence supervision={supervision} />}

      {/* MEH-1508 ch2 Phase B — gluten production-facility line. A sentence,
          so it stays plain text under the tags, not a tag: no badge / icon /
          checkmark (MEH-1259 self-declaration pattern, NOT the MEH-1087
          verified pattern — a checkmark would imply a certificate). Renders
          ONLY for shared / dedicated; 'unknown' shows nothing. §6.4.
          PR #3974: with products, the line moves to the products section
          (ProducerSections) — here only for a business with no products. */}
      {!(producer.products?.length > 0) && producer.gluten_free_facility === "shared" && (
        <p
          className="text-xs text-fg-muted leading-relaxed max-w-read mt-2"
          data-testid="gluten-facility-shared"
        >
          {t("producer.detail.header.gluten_facility.shared")}
        </p>
      )}
      {!(producer.products?.length > 0) && producer.gluten_free_facility === "dedicated" && (
        <p
          className="text-xs text-fg-muted leading-relaxed max-w-read mt-2"
          data-testid="gluten-facility-dedicated"
        >
          {t("producer.detail.header.gluten_facility.dedicated")}
        </p>
      )}

      {/* MEH-2710: the declared (tier 2) tier renders NOTHING here. The
          «ללא תג מאומת · מה זה אומר?» trigger (MEH-1170 → MEH-2634) labelled the
          business by a badge it does NOT have — noise about the platform, not
          the business, and itself a negative label (ADR-022: "never negatively
          labeled"). Directories show a badge only when it exists (Yelp
          Verified License, Airbnb, Thumbtack). ADR-022 gate 1 ("absence
          affirmatively explained in consumer copy") is met by /about/process
          (`process.badge.absence_*`, `process.steps.badge_aside_body`), which
          the verified badge's «איך אנחנו מאמתים?» link and the footer reach. */}

      {/* Quiet actions row (MEH-1334): שמירה · שיתוף. DESKTOP ONLY.
          Desktop: absolutely pinned to the title row's inline-end, two labeled
          actions. MEH-1363 (decision A, MEH-1362): FollowButton removed — the
          heart is the single interest control.
          MEH-1693: the row no longer renders below lg. Mobile's heart moved up
          to the hero overlay beside the share circle (ImageGallery), which is
          an explicit override of MEH-1334 decision 6 — that decision pulled the
          heart OFF the hero to avoid a ❤️-hero/עקבו-row duplication, and the
          duplication died with the mobile row. This also retires MEH-1411's
          lone-heart problem by removing the surface it lived on. The share
          child's own `hidden lg:inline-flex` wrapper went with it: redundant
          once the row itself is desktop-only, and misleading to the next
          reader. 44px tap target + aria-pressed still live in FavoriteButton. */}
      <div
        className="hidden lg:flex items-center gap-1 mt-2 lg:absolute lg:top-0 lg:end-0 lg:mt-0"
        data-business-actions="plain"
        data-testid="producer-actions-row"
      >
        {/* MEH-2916: neither belongs in the owner's preview. A link she
            shared from here would 404 for whoever opened it — the business is
            not public yet — and favouriting her own unapproved page files her
            under someone else's feature. Sapir's ruling, 11/11. */}
        {!isPreview && (
          <>
            <FavoriteButton
              producerId={producer.id}
              producerName={producer.name}
              variant="quiet" businessAction
              onFavorited={onOpenAlerts}
            />
            <ShareButton
              variant="quiet" businessAction
              url={shareUrl}
              title={producer.name}
              description={producer.description}
              city={producer.city}
              category={primaryCategory ? categoryLabel(t, primaryCategory) : undefined}
            />
          </>
        )}
        {/* MEH-2526 permanent updates toggle; MEH-2562 moved it into this row
            (desktop) and onto the hero circles (mobile, ImageGallery) — as a
            lone pill under the header it read as an orphan.
            MEH-2964: out of the owner's preview with the heart and the share,
            for the same reason — it is a visitor subscribe, not her own
            toggle (Sapir, 12/11). */}
        {!isPreview && (
          <ProducerUpdatesButton
            variant="quiet" businessAction
            producerId={producer.id}
            onOpenAlerts={onOpenAlerts}
            onChanged={onUpdatesChanged}
            refreshSignal={updatesSignal ?? alertsOpen}
          />
        )}
      </div>

      {/* MEH-1609 built this mount; MEH-1693 keeps it and changes only what
          opens it. It sits OUTSIDE the actions row (out of flow since MEH-2770): the row is
          `lg:absolute`-pinned to the title's inline-end, so a block panel
          inside it would be pinned too — the exact layout break MEH-1334 cited
          when it suppressed the auto-open panel for variant="quiet". It is
          ALSO outside the hero overlay, which is why the mobile hero heart can
          reuse it instead of needing a second mount. One panel, both hearts,
          both viewports.

          TRADE-OFF (conscious, MEH-1693 §4): retiring the bell gives up the
          RE-ENTRY case MEH-1609 existed for — editing alert prefs on a later
          visit, when no save is happening. That path now lives on /favorites
          (per-card bell). Accepted so the ask lands at the moment of interest
          rather than before it. Restoring re-entry here means a new control,
          not a revert of this wiring. */}
      {/* MEH-2770: the mount stays here, but the panel is now OUT OF FLOW, so
          opening it no longer pushes the page down (Sapir picked option א׳,
          https://claude.ai/artifact/YEJXmQBcycfCg5MMx5aG2T — the YouTube /
          GitHub bell-menu shape). lg+ → absolute, dropping from under the
          pinned actions row (top-12 = the row's 44px + a gap), 320px wide,
          inline-end aligned with «קבלת עדכונים». Below lg → the same floating
          sheet above BottomNav that /favorites uses (FavoritesClient.jsx,
          MEH-1359), with a scrim, because the mobile bell sits on the hero
          and an in-flow panel under the title opened far from the thumb. The
          scrim shares the panel's z token; DOM order puts the panel on top. */}
      {showAlerts && alertsOpen && (
        <>
          <div
            aria-hidden="true"
            data-testid="alerts-panel-scrim"
            className="fixed inset-0 z-alerts-sheet bg-black/40 enter-scrim lg:hidden"
          />
          <div
            ref={alertsPanelRef}
            data-testid="alerts-reentry-panel"
            className="vv-pin enter-popover origin-bottom ltr:lg:origin-top-right rtl:lg:origin-top-left fixed inset-x-3 bottom-[calc(var(--bottom-nav-clearance,calc(4.5rem+env(safe-area-inset-bottom,0px)))+8px)] z-alerts-sheet lg:absolute lg:inset-x-auto lg:bottom-auto lg:top-12 lg:end-0 lg:w-80 lg:z-30"
          >
            <AlertPrefsPanel
              key={panelKey}
              producerId={producer.id}
              producerName={producer.name}
              onClose={onCloseAlerts}
            />
          </div>
        </>
      )}

      {/* MEH-2759: the MEH-291 full_this_week «slow response» box is gone
          with the state (pause-only availability). */}

      {/* MEH-1334 chunk 3: the vacation banner was REMOVED — it repeated the
          return date the gold meta status already owns ("one home per fact").
          A banner returns here only when an owner-authored free-text vacation
          message field exists (MEH-1335 family); until then the status line is
          vacation's single surface. */}
    </div>
  );
}
