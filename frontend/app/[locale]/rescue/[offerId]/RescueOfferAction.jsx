// @ts-check
"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Basket, MapPin } from "@phosphor-icons/react";
import { Link } from "@/i18n/navigation";

import AddToCalendarButton from "@/components/ui/AddToCalendarButton";
import EntityTicket, { TicketFact, TicketFacts, TicketNotices, TicketStub } from "@/components/business/EntityTicket";
import NavigateButton from "@/components/NavigateButton";
import NotAPartyLine from "@/components/public/NotAPartyLine"; // MEH-3570
import { SellerAction } from "@/components/public/SellerDetails";
import { SIDE_CARD_STICKY } from "@/components/ui/side-card";
import { addressNavLinks, coordsNavLinks } from "@/lib/nav-links";
import { hebrewLang } from "@/lib/hebrew-lang";
import { useCityLabel } from "@/lib/place-names-context";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import RefundNote from "@/components/ui/RefundNote";
import LoginPromptModal from "@/components/LoginPromptModal";
import { StickyRegistrationBar, useInView } from "@/components/RegistrationOverlays";
import OrderProblemHelp from "@/components/OrderProblemHelp";
import RescueConfirmation from "@/components/rescue/RescueConfirmation";
import RescueErrorLine from "@/components/rescue/RescueErrorLine";
import RescueReview from "@/components/rescue/RescueReview";
import { loadBagSeller } from "@/lib/seller-details"; // MEH-4467
import { bagDay, rescueCancelText, israelTime, shekels, worthAgorot } from "@/lib/rescue";
import useIsraelToday, { useNow } from "@/lib/use-israel-today";
import StruckPrice from "@/components/ui/StruckPrice";
import Notice from "@/components/ui/Notice";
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
const BAG_WORDS = { own: "offer_page.own_bag", cta: "offer_page.cta", barCta: "offer_page.bar_cta" };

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
 *           · MEH-4118 (`past`: who to write to after the day, with no code,
 *           calendar or cancel; and the same help when her reservation closed)
 *
 * @param {{ offer: any, reservation: ReturnType<typeof import("@/lib/use-rescue-reservation").default>, past?: boolean }} props
 * `past`: an earlier day's bag; only the buyer who reserved it gets here.
 */
export default function RescueOfferAction({ offer, reservation, past = false }) {
  const day = useIsraelToday(); // MEH-3805: «מחר» turns into «היום» at midnight
  const t = useTranslations("rescue");
  const { order, busy, errorKey, loginOpen, setLoginOpen, reviewed, setReviewed, cancelled, missed, businessCancelled, mayHavePaid, reserve, cancel } = reservation;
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
    return (
      <aside className={`mt-6 lg:mt-0 lg:col-start-2 lg:row-start-1 lg:row-span-2 ${SIDE_CARD_STICKY}`}>
        <ReservedBag offer={offer} order={order} busy={busy} errorKey={errorKey} reviewed={reviewed} onReviewed={() => setReviewed(true)} onCancel={cancel} justReserved={asked} past={past} />
      </aside>
    );
  }

  const price = shekels(offer.price_agorot);
  // She may have paid ahead before the cancel: the server's word on her row,
  // or the link itself for a bag reserved in this visit.
  const refund = mayHavePaid || offer.producer?.prepay_link ? <RefundNote name={offer.producer?.name} className="mt-1" testId="rescue-refund-note" /> : null;
  const until = israelTime(offer.pickup_end);
  const button = (label, testId) => (
    <Button type="button" onClick={() => { setAsked(true); reserve(offer.id); }} busy={busy} data-testid={testId} variant="primary" size="lg" className="w-full">
      {label}
    </Button>
  );

  const off = offer.state === "cancelled";
  // No address on a cancelled bag, so a visitor with no notice of her own reads
  // the state above the dashed line: the line never opens the card.
  const offSaid = off && !past && !(cancelled || businessCancelled || missed);
  // A past bag's texts about «today» are not true any more.
  const said = past || missed || (businessCancelled && off) || offSaid;
  const p = offer.producer;
  const nav = bagNavLinks(offer);
  // Her reservation is over with no code to show: money may still be owed.
  const closed = past || missed || businessCancelled;

  const ticket = (
    <EntityTicket testId="rescue-offer-action" className={closed ? "" : "lg:row-span-2"}>
      <LoginPromptModal
        open={loginOpen}
        reason="rescue"
        onClose={() => setLoginOpen(false)}
        title={t("login_prompt_title")}
        message={t("login_prompt_message")}
        nextPath={typeof window !== "undefined" ? `${window.location.pathname}${window.location.search}` : "/rescue"}
      />
      <BagNotices reservation={reservation} refund={refund} past={past} offKey={offSaid ? (tomorrow ? STATE_KEY_TOMORROW : STATE_KEY).cancelled : null} />
      {/* A cancelled bag: the notice says not to come, so no address. */}
      {!off && <BagFacts offer={offer} />}
      <TicketStub
        price={t("row.price", { price })}
        priceTestId="rescue-offer-price"
        note={<Worth offer={offer} t={t} />}
        action={available && <div ref={buttonRef}>{button(t(words.cta), "rescue-reserve")}</div>}
        under={ownBag ? (
          <p className="text-sm text-fg-muted" data-testid="rescue-own-bag">
            {t(words.own)}{" "}
            <Link href="/producer/dashboard/rescue" className="text-primary font-semibold text-link">{t("offer_page.own_bag_link")}</Link>
          </p>
        ) : available ? (
          <ReserveTerms offer={offer} errorKey={errorKey} />
        ) : (
          <NotForReserving state={offer.state} tomorrow={tomorrow} said={said} />
        )}
        actions={[
          !off && !past && nav && <NavigateButton key="nav" look="action" links={nav} testId="rescue-ticket-nav" />,
          available && offer.price_agorot > 0 && <SellerAction key="seller" load={() => loadBagSeller(offer.id)} testId="rescue-seller" />,
        ]}
      />
      {available && buttonInView === false && (
        <StickyRegistrationBar note={t("offer_page.bar_note", { price, until })}>
          {button(t(words.barCta), "rescue-reserve-bar")}
        </StickyRegistrationBar>
      )}
    </EntityTicket>
  );
  if (!closed) return ticket;
  return (
    <div className="space-y-4 lg:row-span-2">
      {ticket}
      <BagProblemHelp offer={offer} />
    </div>
  );
}

/** Who to write to about this bag. @param {{ offer: any, code?: string | null }} props */
function BagProblemHelp({ offer, code = null }) {
  const t = useTranslations("order_help");
  return <OrderProblemHelp producerId={offer.producer?.id} kind="bag" message={t("bag_text", { code: code || "none" })} />;
}

/** When she pays, until when she may cancel, and who the seller is.
 * @param {{ offer: any, errorKey: any }} props */
function ReserveTerms({ offer, errorKey }) {
  const now = useNow(); // MEH-3987: never the clock in a component body
  const day = useIsraelToday();
  const t = useTranslations("rescue");
  const cutoffPassed = new Date(offer.cancel_until) <= now;
  return (
    <>
      <RescueErrorLine errorKey={errorKey} />
      <p className="text-sm text-fg-muted" data-testid="rescue-section-terms">
        {cutoffPassed ? t("offer_page.pay_no_cancel") : t("offer_page.pay_cancel_until", { time: rescueCancelText(offer.cancel_until, t, day) /* MEH-3702 */ })}
      </p>
      <NotAPartyLine name={offer.producer?.name} testId="rescue-not-a-party" centred={false} />
    </>
  );
}

/** What happened to her reservation, or to the bag.
 * @param {{ reservation: any, refund: import("react").ReactNode, offKey: string | null, past?: boolean }} props */
function BagNotices({ reservation, refund, offKey, past = false }) {
  const t = useTranslations("rescue");
  const tMine = useTranslations("my_orders.bag_status");
  const { cancelled, missed, businessCancelled, businessCancelledDay } = reservation;
  if (!(cancelled || businessCancelled || missed || offKey)) return null;
  return (
    <TicketNotices>
      {cancelled && <Notice as="p" role="status" ref={revealOnMount} data-testid="rescue-cancelled-notice">{t("section.cancelled")}{refund}</Notice>}
      {businessCancelled && <Notice as="p" tone="warning" role="status" data-testid="rescue-business-cancelled">{past ? tMine("cancelled_by_business") : t(businessCancelledDay === "tomorrow" ? "section.business_cancelled_tomorrow" : "section.business_cancelled")}{refund}</Notice>}
      {offKey && <Notice as="p" tone="warning" data-testid="rescue-offer-unavailable">{t(offKey)}</Notice>}
      {missed && <Notice as="p" tone="warning" role="status" data-testid="rescue-missed">{t("section.missed")}</Notice>}
    </TicketNotices>
  );
}

/** How many are left, and where. @param {{ offer: any }} props */
function BagFacts({ offer }) {
  const t = useTranslations("rescue");
  const cityLabel = useCityLabel();
  const p = offer.producer;
  const address = addressLine(p?.location_address, p?.location_address ? p?.location_city : cityLabel(p?.location_city));
  return (
    <TicketFacts>
      {offer.state === "available" && (
        <TicketFact icon={Basket} testId="rescue-offer-stock">
          <b className="font-semibold">{t(offer.item_name ? "row.left_short" : "row.left", { count: offer.qty_left })}</b>
        </TicketFact>
      )}
      {address && <TicketFact icon={MapPin} testId="rescue-offer-ticket-address"><span lang={hebrewLang(address)}>{address}</span></TicketFact>}
    </TicketFacts>
  );
}

/** The way to the pickup place. @param {any} offer */
function bagNavLinks(offer) {
  return coordsNavLinks(offer.lat, offer.lng) ?? addressNavLinks(offer.producer?.location_address, offer.producer?.location_city);
}

/** The reserved bag: the confirmation and code, its calendar entry, and the review once it was handed.
 * @param {{ offer: any, order: any, busy: boolean, errorKey: any, reviewed: boolean, onReviewed: () => void, onCancel: () => any, justReserved: boolean, past: boolean }} props */
function ReservedBag({ offer, order, busy, errorKey, reviewed, onReviewed, onCancel, justReserved, past }) {
  const t = useTranslations("rescue");
  const pickupLine = addressLine(offer.producer?.location_address, offer.producer?.location_city) || null;
  return (
    <div className="space-y-4" data-testid="rescue-offer-reserved">
      {/* A past bag nobody marked: no code to say, no day to come. */}
      {(!past || order.status === "handed") && <RescueConfirmation
        order={order}
        justReserved={justReserved}
        onCancel={onCancel}
        cancelling={busy}
        place={{ name: offer.producer?.name, address: pickupLine }} // MEH-3704
        prepay={{ link: offer.producer?.prepay_link ?? null, timing: offer.producer?.prepay_timing ?? null }} // MEH-3895
        nav={<NavigateButton links={bagNavLinks(offer)} testId="rescue-reserved-nav" />}
        calendar={offer.pickup_start && offer.pickup_end && (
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
        )}
      />}
      <RescueErrorLine errorKey={errorKey} />
      {/* Above the review: someone with a complaint finds the door before she rates and leaves. */}
      <BagProblemHelp offer={offer} code={order.pickup_code} />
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
      <Link href="/rescue" className="inline-flex min-h-touch items-center text-primary font-semibold text-link" data-testid="rescue-other-bags">
        {t("offer_page.other_bags")}
      </Link>
    );
  }
  return (
    <InlineMessage tone="info" variant="box" className="rounded-md px-3 py-2 grid gap-1" data-testid="rescue-offer-unavailable">
      <span className="text-text">{t((tomorrow ? STATE_KEY_TOMORROW : STATE_KEY)[state])}</span>
      <Link href="/rescue" className="tap-area text-primary font-semibold text-link">{t("offer_page.other_bags")}</Link>
    </InlineMessage>
  );
}

/** What it is worth beside what she pays: a range when the business gave one. */
function Worth({ offer, t }) {
  const low = worthAgorot(offer);
  if (low === null) return null;
  // An item has a real regular price: struck. A bag's worth is an estimate that
  // was never a price, so it is a line of words (MEH-4467).
  const struck = Boolean(offer.item_name);
  const high = typeof offer.value_max_agorot === "number" && offer.value_max_agorot > low ? offer.value_max_agorot : null;
  const [min, max] = rangePair(shekels(low), shekels(high));
  return (
    <>
      {struck && <StruckPrice className="numeric" testId="rescue-offer-worth">{t("row.price", { price: shekels(low) })}</StruckPrice>}
      <span className={struck ? "sr-only" : ""} data-testid="rescue-offer-worth-text">
        {high === null
          ? t(struck ? "offer_page.regular_price" : "offer_page.worth_one", { min: shekels(low) })
          : t("offer_page.worth_range", { min, max })}
      </span>
    </>
  );
}
