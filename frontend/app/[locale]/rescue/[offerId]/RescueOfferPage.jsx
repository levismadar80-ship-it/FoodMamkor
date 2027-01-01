// @ts-check
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ShoppingBagOpen } from "@phosphor-icons/react";

import { Link } from "@/i18n/navigation";
import ListLoadError from "@/components/ui/ListLoadError";
import EntityCover from "@/components/EntityCover";
import OwnerRow from "@/components/OwnerRow";
import PickupLine from "@/components/offer-detail/PickupLine"; // MEH-3610
import ShareButton from "@/components/ShareButton";
import ReviewExcerpt from "@/app/[locale]/producer/[id]/components/ReviewExcerpt";
import BusinessRating from "@/components/ui/BusinessRating";
import BagRow from "@/components/rescue/BagRow";
import MoreFromBusiness from "@/components/offer-detail/MoreFromBusiness";
import EmptyState from "@/components/ui/EmptyState";
import { SkeletonBlock } from "@/components/Skeleton";
import { bagDay, fetchBusinessOffers, fetchOffer, pickupEnds } from "@/lib/rescue";
import { readFirstReviewsPage } from "@/lib/reviews-page";
import { excerptFromReviewsPage } from "@/lib/review-excerpt";
import useIsraelToday from "@/lib/use-israel-today";
import { producerPath } from "@/lib/producer-path";
import useMoreFromBusiness from "@/lib/use-more-from-business";
import useRescueReservation from "@/lib/use-rescue-reservation";

import RescueOfferAction from "./RescueOfferAction";
import RescueOfferDetails from "./RescueOfferDetails";
import PageTitle from "@/components/ui/PageTitle";
import { useCityLabel } from "@/lib/place-names-context";
import { hebrewLang } from "@/lib/hebrew-lang";
import KindLine from "@/components/public/KindLine";
import { SIDE_CARD_STICKY } from "@/components/ui/side-card";

/**
 * Module:   RescueOfferPage
 * Purpose:  The bag page's body (MEH-3586): loads the bag by id, then lays it
 *           out like the event page — cover, title and business row, a side
 *           card with price and the reserve button (under the title on a
 *           phone), and the details below.
 * Does NOT: decide what a reservation does — lib/use-rescue-reservation.js.
 *           This page is the only place a bag is reserved; the business-page
 *           card links here (MEH-3586).
 * Related:  ./RescueOfferAction.jsx, ./RescueOfferDetails.jsx,
 *           backend/app/routers/rescue.py get_offer
 * History:  MEH-3586 (creation) · MEH-3610 (pickup line = shared
 *           components/offer-detail/PickupLine, the group buy's line)
 *
 * @param {{ offerId: string }} props
 */
export default function RescueOfferPage({ offerId }) {
  const day = useIsraelToday(); // MEH-3805: «מחר» turns into «היום» at midnight
  const t = useTranslations("rescue");
  const cityLabel = useCityLabel();
  const tHome = useTranslations("rescue.home");
  const [offer, setOffer] = useState(/** @type {any} */ (undefined));
  const [failed, setFailed] = useState(false);
  const [quote, setQuote] = useState(/** @type {string | null} */ (null));

  // A newer load (a reload after a cancel) wins; an older answer is dropped.
  const latest = useRef(0);
  const load = useCallback(
    (keepOnError = false) => {
      const ticket = ++latest.current;
      return fetchOffer(offerId)
        // Sapir 09/12: the review quote sits under the business row, so it is
        // read with the bag and drawn in the same frame: nothing below it (the
        // reserve card) moves. No reviews → no read. A failed read → no quote.
        .then(async (row) => {
          const excerpt =
            row?.producer?.reviews_count > 0
              ? await readFirstReviewsPage(row.producer.id)
                  .then(excerptFromReviewsPage)
                  .catch(() => /* undefined: the reviews line is left out; lib/api.js reported a 5xx */ undefined)
              : null;
          if (ticket !== latest.current) return;
          setOffer(row);
          // undefined = the read failed: keep the quote already shown, if any.
          if (excerpt !== undefined) setQuote(excerpt);
          setFailed(false);
        })
        .catch(() => {
          if (ticket === latest.current && !keepOnError) setFailed(true);
        });
    },
    [offerId],
  );
  useEffect(() => {
    load();
    // Leaving the page (or another bag) drops the answer still on its way.
    return () => {
      latest.current += 1;
    };
  }, [load]);

  const reservation = useRescueReservation({
    producerId: offer?.producer?.id,
    offerId: offer?.id,
    onCancelled: () => load(true),
  });

  const moreOffers = useMoreFromBusiness(offer?.producer?.id, offer?.id, fetchBusinessOffers);

  const retry = () => {
    setFailed(false);
    load();
  };
  if (failed) {
    return (
      <Shell t={t}>
        <ListLoadError inline message={t("list.failed")} onRetry={retry} testId="rescue-offer-load-error" />
        <Link href="/rescue" className="mt-2 inline-flex min-h-touch items-center text-primary font-semibold text-link">{t("offer_page.other_bags")}</Link>
      </Shell>
    );
  }
  if (offer === undefined) {
    return (
      <Shell t={t}>
        <p className="sr-only" role="status">{t("offer_page.loading")}</p>
        <SkeletonBlock as="div" watch className="h-[210px] w-full rounded-md" />
        <SkeletonBlock as="div" className="h-8 w-2/3 mt-5" />
      </Shell>
    );
  }
  if (offer === null) return <NotFound t={t} />;

  const producer = offer.producer;
  const businessHref = producerPath(producer);
  const town = producer.location_city || producer.city;
  // MEH-4421: a single item is named by itself and shows its own photo.
  const itemName = offer.item_name || null;
  const ends = pickupEnds(offer);
  const coverUrl = offer.item_image_url || producer.image_url;
  const eyebrow = itemName ? tHome("title") : t("offer_page.eyebrow");
  const pickupLabel = (/** @type {string} */ date) => t(bagDay(date, day) === "tomorrow" ? "offer_page.pickup_title_tomorrow" : "offer_page.pickup_title");
  const shareTitle = `${itemName || eyebrow} · ${producer.name}`;

  return (
    <div className="pb-32 lg:pb-12" data-testid="rescue-offer-page" data-state={offer.state}>
      {/* Sapir 21/11: a green band with a basket icon looked unprofessional.
          With the business's photo → the cover; without one → no cover at
          all, the page opens on the title (the group-buy card dropped its
          icon tile the same day, #5044). */}
      {coverUrl && (
        <EntityCover
          imageUrl={coverUrl}
          alt={itemName || producer.name}
          actions={<ShareButton variant="overlay" subject="rescue" title={shareTitle} city={town || undefined} />}
          testIdPrefix="rescue-offer"
        />
      )}
      <div className="max-w-7xl mx-auto px-4 pt-5 lg:pt-8 lg:grid lg:grid-cols-[1fr_360px] lg:grid-rows-[auto_1fr] lg:gap-x-12 lg:items-start">
        <div className="lg:col-start-1">
          <div className="flex items-center gap-3 mb-3" data-testid="rescue-offer-eyebrow-row">
            <KindLine Icon={ShoppingBagOpen} href="/rescue" data-testid="rescue-offer-kind">{eyebrow}</KindLine>
            {/* No cover → share sits on this row instead of the photo's corner. */}
            {!coverUrl && (
              <div className="ms-auto" data-testid="rescue-offer-share-inline">
                <ShareButton variant="outline" subject="rescue" title={shareTitle} city={town || undefined} />
              </div>
            )}
          </div>
          <PageTitle kind="page" className="mb-2" data-testid="rescue-offer-title">
            {itemName || producer.name}
          </PageTitle>
          {/* TGTG puts the pickup window right under the name: it is the
              first thing a buyer decides on, and on a phone the «where»
              section starts below the fold. */}
          <PickupLine
            label={pickupLabel(offer.date)}
            text={ends ? `${ends.from}–${ends.until}` : ""}
            testId="rescue-offer-pickup"
            className="mb-4"
          />
          <OwnerRow href={businessHref} name={producer.name} logoUrl={producer.logo_url} testId="rescue-offer-business">
            <span className="block font-semibold">{t("offer_page.business_link", { name: producer.name })}</span>
            {/* The business's own one-liner (Wolt's «about the venue» line): who packs the bag. */}
            {producer.short_description && (
              <span className="block text-sm text-text line-clamp-2" data-testid="rescue-offer-business-about" lang={hebrewLang(producer.short_description)}>
                <bdi>{producer.short_description}</bdi>
              </span>
            )}
            <span className="flex items-center gap-2 text-sm text-fg-muted">
              {town && <span>{cityLabel(town)}</span>}
              {/* From 3 reviews, as on every card; one or two → how many, no average. */}
              <BusinessRating business={producer} testId="rescue-offer" />
            </span>
          </OwnerRow>
          {/* Sapir 05/12 · 09/12: what buyers say, beside who packs the bag, as
              Too Good To Go and Wolt put it — the business page's own quote,
              linked to its reviews. Read with the bag (load), never after. */}
          <ReviewExcerpt
            producerId={producer.id}
            initialExcerpt={quote}
            href={producerPath(producer, "reviews") || "#reviews"}
          />
        </div>

        <aside className={`mt-6 lg:mt-0 lg:col-start-2 lg:row-start-1 lg:row-span-2 ${SIDE_CARD_STICKY}`}>
          <RescueOfferAction offer={offer} reservation={reservation} />
        </aside>

        <div className="lg:col-start-1">
          {/* A bag that can't be reserved has no cancel rule to read, except
              for the buyer who already holds one. */}
          <RescueOfferDetails offer={offer} showCancel={offer.state === "available" || Boolean(reservation.order)} />
          <MoreFromBusiness
            title={t("offer_page.more_from", { name: producer.name })}
            items={moreOffers}
            renderRow={(other) => <BagRow offer={other} pickupLabel={pickupLabel(other.date)} />}
            headingId="rescue-offer-more-heading"
            testId="rescue-offer-more"
            className="mt-8"
          />
        </div>
      </div>
    </div>
  );
}

/** The frame of the loading / failed / not-found states — with an h1, so no
 *  state of the page is left without one. */
function Shell({ t, children }) {
  return (
    <div className="max-w-7xl mx-auto px-4 pt-5 pb-12">
      <h1 className="sr-only">{t("section.title")}</h1>
      {children}
    </div>
  );
}

/** Another day's bag, a mistyped id, or a business no longer listed. */
function NotFound({ t }) {
  return (
    <Shell t={t}>
      <div data-testid="rescue-offer-not-found">
        <EmptyState
          icon={ShoppingBagOpen}
          title={t("offer_page.not_found_title")}
          description={t("offer_page.not_found_body")}
          ctaLabel={t("offer_page.other_bags")}
          ctaHref="/rescue"
          headingLevel={2}
        />
      </div>
    </Shell>
  );
}
