// @ts-check
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ShoppingBagOpen } from "@phosphor-icons/react";

import { Link } from "@/i18n/navigation";
import ListLoadError from "@/components/ui/ListLoadError";
import EntityCover from "@/components/EntityCover";
import EntityHead from "@/components/business/EntityHead";
import PickupLine from "@/components/offer-detail/PickupLine"; // MEH-3610
import ShareButton from "@/components/ShareButton";
import BagRow from "@/components/rescue/BagRow";
import MoreFromBusiness from "@/components/offer-detail/MoreFromBusiness";
import EmptyState from "@/components/ui/EmptyState";
import { SkeletonBlock } from "@/components/Skeleton";
import { useOptionalAuth } from "@/lib/auth-context";
import { formatDate } from "@/lib/format-date";
import { bagDay, fetchBusinessOffers, fetchOffer, isPastBag, pickupEnds } from "@/lib/rescue";
import { useLatestRef } from "@/lib/use-latest-ref";
import useIsraelToday, { useNow } from "@/lib/use-israel-today";
import { producerPath } from "@/lib/producer-path";
import useMoreFromBusiness from "@/lib/use-more-from-business";
import { bagSubject, useAssistantSubject } from "@/lib/assistant-subject"; // MEH-4821
import useRescueReservation from "@/lib/use-rescue-reservation";

import RescueOfferAction from "./RescueOfferAction";
import RescueOfferDetails from "./RescueOfferDetails";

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
 *           components/offer-detail/PickupLine, the group buy's line) ·
 *           MEH-4118 (a past week's bag opens for the buyer who reserved it)
 *
 * @param {{ offerId: string }} props
 */
export default function RescueOfferPage({ offerId }) {
  const day = useIsraelToday(); // MEH-3805: «מחר» turns into «היום» at midnight
  const t = useTranslations("rescue");
  const tHome = useTranslations("rescue.home");
  const [offer, setOffer] = useState(/** @type {any} */ (undefined));
  const [failed, setFailed] = useState(false);
  const now = useNow();
  const locale = useLocale();
  // MEH-4118: a past bag answers only the buyer who reserved it, so a "not
  // found" counts once it was asked as her. `askedAs` = who the last answer was for.
  const auth = useOptionalAuth();
  const userId = auth?.user?.id ?? null;
  const userIdRef = useLatestRef(userId);
  const [askedAs, setAskedAs] = useState(/** @type {string | null} */ (null));

  // A newer load (a reload after a cancel) wins; an older answer is dropped.
  const latest = useRef(0);
  const load = useCallback(
    (keepOnError = false) => {
      const ticket = ++latest.current;
      const asker = userIdRef.current;
      return fetchOffer(offerId)
        .then((row) => {
          if (ticket !== latest.current) return;
          setOffer(row);
          setAskedAs(asker);
          setFailed(false);
        })
        .catch(() => {
          if (ticket === latest.current && !keepOnError) setFailed(true);
        });
    },
    [offerId, userIdRef],
  );
  useEffect(() => {
    load();
    // Leaving the page (or another bag) drops the answer still on its way.
    return () => {
      latest.current += 1;
    };
  }, [load]);

  const askAgain = offer === null && userId !== null && askedAs !== userId;
  useEffect(() => {
    if (askAgain) load();
  }, [askAgain, load]);

  const reservation = useRescueReservation({
    producerId: offer?.producer?.id,
    offerId: offer?.id,
    onCancelled: () => load(true),
  });

  const moreOffers = useMoreFromBusiness(offer?.producer?.id, offer?.id, fetchBusinessOffers);

  useAssistantSubject(bagSubject(offer, offer?.item_name || t("offer_page.assistant_name", { business: offer?.producer?.name ?? "" })));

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
  if (offer === undefined || askAgain || (offer === null && auth?.loading)) {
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
  const past = isPastBag(offer, day, now);
  const pickupLabel = (/** @type {string} */ date) => t(bagDay(date, day) === "tomorrow" ? "offer_page.pickup_title_tomorrow" : "offer_page.pickup_title");
  const shareTitle = `${itemName || eyebrow} · ${producer.name}`;

  return (
    <div className="pb-32 lg:pb-12" data-testid="rescue-offer-page" data-state={offer.state}>
      {/* Sapir 21/11: a green band with a basket icon looked unprofessional.
          With the business's photo → the cover; without one → no cover at
          all, the page opens on the title (the group-buy card dropped its
          icon tile the same day, #5044). */}
      <EntityCover
        imageUrl={coverUrl}
        alt={itemName || producer.name}
        actions={<ShareButton variant="overlay" subject="rescue" title={shareTitle} city={town || undefined} />}
        testIdPrefix="rescue-offer"
      />
      <div className="max-w-7xl mx-auto px-4 pt-5 lg:pt-8 lg:grid lg:grid-cols-[1fr_360px] lg:grid-rows-[auto_1fr] lg:gap-x-12 lg:items-start">
        <div className="lg:col-start-1">
          <EntityHead
            joined={!reservation.order}
            testId="rescue-offer"
            photo={coverUrl}
            title={itemName || eyebrow}
            kind={itemName ? { Icon: ShoppingBagOpen, label: eyebrow, href: "/rescue", testId: "rescue-offer-kind" } : null}
            facts={[
              <PickupLine key="pickup" label={past ? formatDate(offer.date, locale) : pickupLabel(offer.date)} text={ends ? `${ends.from}–${ends.until}` : ""} testId="rescue-offer-pickup" className="" />,
            ]}
            business={{ ...producer, city: town, href: businessHref }}
          />
        </div>

        <RescueOfferAction offer={offer} reservation={reservation} past={past} />

        <div className="lg:col-start-1">
          {/* A bag that can't be reserved has no cancel rule to read, except
              for the buyer who already holds one. */}
          <RescueOfferDetails offer={offer} showCancel={offer.state === "available" || (Boolean(reservation.order) && !past)} />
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

/** Another day's bag (unless she reserved it), a mistyped id, or a business no longer listed. */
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
