// @ts-check
"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

import AddToCalendarButton from "@/components/ui/AddToCalendarButton";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import RefundNote from "@/components/ui/RefundNote";
import LoginPromptModal from "@/components/LoginPromptModal";
import { StickyRegistrationBar, useInView } from "@/components/RegistrationOverlays";
import RescueConfirmation from "@/components/rescue/RescueConfirmation";
import RescueErrorLine from "@/components/rescue/RescueErrorLine";
import RescueReview from "@/components/rescue/RescueReview";
import NotAPartyLine from "@/components/public/NotAPartyLine"; // MEH-3570
import { loadBagSeller } from "@/lib/seller-details"; // MEH-4467
import { bagDay, rescueCancelText, israelTime, shekels, worthAgorot } from "@/lib/rescue";
import useIsraelToday, { useNow } from "@/lib/use-israel-today";
import StruckPrice from "@/components/ui/StruckPrice";
import { rangePair } from "@/lib/bidi";
import { addressLine } from "@/lib/address-line";
import revealOnMount from "@/lib/reveal-on-mount";
import { useOptionalAuth } from "@/lib/auth-context"; // MEH-3691
import { ownsBusiness } from "@/lib/own-business"; // MEH-3691

const STATE_KEY = {
  sold_out: "offer_page.state_sold_out",
  cancelled: "offer_page.state_cancelled",
  ended: "offer_page.state_ended",
};
// MEH-3702: tomorrow's bag names its day. «נסגרו» only happens on the day.
const STATE_KEY_TOMORROW = {
  ...STATE_KEY,
  sold_out: "offer_page.state_sold_out_tomorrow",
  cancelled: "offer_page.state_cancelled_tomorrow",
};

// MEH-4421: «לשריין», not «לשריין סל», when the offer is one item.
const ITEM_WORDS = { own: "offer_page.own_item", cta: "offer_page.item_bar_cta", barCta: "offer_page.item_bar_cta" };
const BAG_WORDS = { own: "offer_page.own_bag", cta: "section.cta", barCta: "offer_page.bar_cta" };

/**
 * Module:   RescueOfferAction
 * Purpose:  The bag page's side card (MEH-3586): price against the worth,
 *           how many are left, the reserve button and the free-cancel line —
 *           or, once reserved, the same confirmation and code the business
 *           page shows. On a phone a sticky bar repeats price and button.
 * Does NOT: hold reservation state (lib/use-rescue-reservation.js) or invent a
 *           discount: the worth is the business's own low estimate, shown
 *           only when it is above the price (worthAgorot).
 *           A reserved bag also gets «הוספה ליומן» for the pickup window
 *           (the shared AddToCalendarButton, MEH-3616).
 * History:  MEH-3586 (creation) · MEH-3570 (not-a-party line under the button) · MEH-3636 (add to calendar)
 *           · MEH-3702 (tomorrow's bag: its states and the business-cancel notice)
 *
 * @param {{ offer: any, reservation: ReturnType<typeof import("@/lib/use-rescue-reservation").default> }} props
 */
export default function RescueOfferAction({ offer, reservation }) {
  const now = useNow(); // MEH-3987: never the clock in a component body
  const day = useIsraelToday(); // MEH-3805: «מחר» turns into «היום» at midnight
  const t = useTranslations("rescue");
  const { order, busy, errorKey, loginOpen, setLoginOpen, reviewed, setReviewed, cancelled, missed, businessCancelled, businessCancelledDay, mayHavePaid, reserve, cancel } = reservation;
  const tomorrow = bagDay(offer.date, day) === "tomorrow";
  const words = offer.item_name ? ITEM_WORDS : BAG_WORDS;
  // REUSES: components/RegistrationOverlays.jsx useInView — the phone bar
  // comes up only once the card's own button has scrolled away (the event
  // page rule), so the two buttons are never on screen together.
  const buttonRef = useRef(null);
  const [asked, setAsked] = useState(false); // reserved here and now, not read back on a later visit
  // MEH-3691 (04/12): the business's own account does not reserve its own
  // bag (the reserve route answers 403); it gets a line to the dashboard.
  const user = useOptionalAuth()?.user;
  const ownBag = ownsBusiness(user, offer.producer?.id);
  const available = !order && !ownBag && offer.state === "available";
  const buttonInView = useInView(buttonRef, available);

  if (order) {
    return <ReservedBag offer={offer} order={order} busy={busy} errorKey={errorKey} reviewed={reviewed} onReviewed={() => setReviewed(true)} onCancel={cancel} justReserved={asked} />;
  }

  const price = shekels(offer.price_agorot);
  // She may have paid ahead before the cancel: the server's word on her row,
  // or the link itself for a bag reserved in this visit.
  const refund = mayHavePaid || offer.producer?.prepay_link ? <RefundNote name={offer.producer?.name} className="mt-1" testId="rescue-refund-note" /> : null;
  const until = israelTime(offer.pickup_end);
  const cancelUntil = rescueCancelText(offer.cancel_until, t, day); // MEH-3702
  const cutoffPassed = new Date(offer.cancel_until) <= now;
  const button = (label, testId) => (
    <Button type="button" onClick={() => { setAsked(true); reserve(offer.id); }} busy={busy} data-testid={testId} variant="primary" size="lg" className="w-full">
      {label}
    </Button>
  );

  return (
    <Card className="grid gap-3 lg:shadow-lg" data-testid="rescue-offer-action">
      <LoginPromptModal
        open={loginOpen}
        reason="rescue"
        onClose={() => setLoginOpen(false)}
        title={t("login_prompt_title")}
        message={t("login_prompt_message")}
        nextPath={typeof window !== "undefined" ? `${window.location.pathname}${window.location.search}` : "/rescue"}
      />
      {cancelled && <Notice testId="rescue-cancelled-notice" innerRef={revealOnMount}>{t("section.cancelled")}{refund}</Notice>}
      {businessCancelled && <Notice testId="rescue-business-cancelled">{t(businessCancelledDay === "tomorrow" ? "section.business_cancelled_tomorrow" : "section.business_cancelled")}{refund}</Notice>}

      {missed && <Notice testId="rescue-missed">{t("section.missed")}</Notice>}

      <PriceRow offer={offer} price={price} t={t} />

      {ownBag ? (
        <p className="font-body-sm text-sm text-fg-muted" data-testid="rescue-own-bag">
          {t(words.own)}{" "}
          <Link href="/producer/dashboard/rescue" className="text-primary font-semibold underline">{t("offer_page.own_bag_link")}</Link>
        </p>
      ) : available ? (
        <>
          <RescueErrorLine errorKey={errorKey} />
          <div ref={buttonRef}>{button(t(words.cta), "rescue-reserve")}</div>
          <NotAPartyLine name={offer.producer?.name} loadSeller={offer.price_agorot ? () => loadBagSeller(offer.id) : null} testId="rescue-not-a-party" />
          <p className="font-body-sm text-sm text-fg-muted text-center" data-testid="rescue-section-terms">
            {cutoffPassed ? t("section.no_cancel") : t("section.cancel_until", { time: cancelUntil })}
          </p>
          {buttonInView === false && (
            <StickyRegistrationBar note={t("offer_page.bar_note", { price, until })}>
              {button(t(words.barCta), "rescue-reserve-bar")}
            </StickyRegistrationBar>
          )}
        </>
      ) : (
        <NotForReserving state={offer.state} tomorrow={tomorrow} said={missed || (businessCancelled && offer.state === "cancelled")} />
      )}
    </Card>
  );
}

/** The reserved bag: the confirmation and code, its calendar entry, and the review once it was handed.
 * @param {{ offer: any, order: any, busy: boolean, errorKey: any, reviewed: boolean, onReviewed: () => void, onCancel: () => any, justReserved: boolean }} props */
function ReservedBag({ offer, order, busy, errorKey, reviewed, onReviewed, onCancel, justReserved }) {
  const t = useTranslations("rescue");
  const pickupLine = addressLine(offer.producer?.location_address, offer.producer?.location_city) || null;
  return (
    <div className="space-y-4" data-testid="rescue-offer-reserved">
      <RescueConfirmation
        order={order}
        justReserved={justReserved}
        onCancel={onCancel}
        cancelling={busy}
        place={{ name: offer.producer?.name, address: pickupLine }} // MEH-3704
        prepay={{ link: offer.producer?.prepay_link ?? null, timing: offer.producer?.prepay_timing ?? null }} // MEH-3895
      >
        {order.status === "reserved" && offer.pickup_start && offer.pickup_end && (
          <div className="mt-4 flex justify-center">
            <AddToCalendarButton
              testId="rescue-offer-add-to-calendar"
              slot={{
                uid: `bag-${order.id}`,
                start: offer.pickup_start,
                end: offer.pickup_end,
                title: t("offer_page.calendar_title", { business_name: offer.producer?.name ?? "" }),
                location: pickupLine,
                // The bag page is public, but the pickup code is not: no URL,
                // so the calendar entry never carries anything secret.
              }}
            />
          </div>
        )}
      </RescueConfirmation>
      <RescueErrorLine errorKey={errorKey} />
      {/* The review only once the business marked it handed (409 before). */}
      {order.status === "handed" && !reviewed && <RescueReview orderId={order.id} goesPublic={order.review_goes_public} onDone={onReviewed} />}
      {reviewed && (
        <p className="font-body-sm text-sm text-fg-muted" data-testid="rescue-review-thanks">{t("review.thanks")}</p>
      )}
    </div>
  );
}

/** Why this bag can't be reserved, and the way to the others.
 * @param {{ state: string, tomorrow: boolean, said: boolean }} props `said`: a notice above already says why */
function NotForReserving({ state, tomorrow, said }) {
  const t = useTranslations("rescue");
  if (said) {
    return (
      <Link href="/rescue" className="inline-flex min-h-touch items-center text-primary font-semibold underline" data-testid="rescue-other-bags">
        {t("offer_page.other_bags")}
      </Link>
    );
  }
  return (
    <InlineMessage tone="info" variant="box" className="rounded-md px-3 py-2 grid gap-1" data-testid="rescue-offer-unavailable">
      <span className="text-text">{t((tomorrow ? STATE_KEY_TOMORROW : STATE_KEY)[state])}</span>
      <Link href="/rescue" className="tap-area text-primary font-semibold underline">{t("offer_page.other_bags")}</Link>
    </InlineMessage>
  );
}

function Notice({ testId, children, innerRef = undefined }) {
  return (
    <p ref={innerRef} role="status" data-testid={testId} className="font-body-sm text-sm text-text bg-surface-card border border-border rounded-md px-4 py-3">
      {children}
    </p>
  );
}

/** Price, the worth (a range when the business gave one), and the stock. */
function PriceRow({ offer, price, t }) {
  const low = worthAgorot(offer);
  // An item has a real regular price: struck. A bag's worth is an estimate that
  // was never a price, so it is a line of words (MEH-4467).
  const struck = low !== null && Boolean(offer.item_name);
  const high = typeof offer.value_max_agorot === "number" && low !== null && offer.value_max_agorot > low ? offer.value_max_agorot : null;
  const [min, max] = rangePair(shekels(low), shekels(high));
  return (
    <div className="flex flex-wrap items-start gap-3">
      <div className="leading-tight">
        <b className="block font-headline-display font-bold text-3xl text-text numeric" data-testid="rescue-offer-price">
          {t("row.price", { price })}
        </b>
        {struck && (
          <StruckPrice className="block text-sm numeric" testId="rescue-offer-worth">
            {t("row.price", { price: shekels(low) })}
          </StruckPrice>
        )}
        {low !== null && (
          <span className={struck ? "sr-only" : "block text-sm text-fg-muted"} data-testid="rescue-offer-worth-text">
            {high === null
              ? t(offer.item_name ? "offer_page.regular_price" : "offer_page.worth_one", { min: shekels(low) })
              : t("offer_page.worth_range", { min, max })}
          </span>
        )}
      </div>
      {offer.state === "available" && (
        <span className="ms-auto text-xs font-bold text-gold-deep bg-gold-deep/10 rounded-full px-2.5 py-0.5 whitespace-nowrap" data-testid="rescue-offer-stock">
          {t(offer.item_name ? "row.left_short" : "row.left", { count: offer.qty_left })}
        </span>
      )}
    </div>
  );
}
