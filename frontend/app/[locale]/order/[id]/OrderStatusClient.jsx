// @ts-check
"use client";

/**
 * Module:   OrderStatusClient
 * Purpose:  The buyer's status page for one on-site order: where it stands,
 *           when and where to collect it, the pickup code, what to pay, and
 *           the two things she can do — cancel, or accept a proposed change.
 * Touches:  lib/buyer-order.js (POST /product-orders/status…). Reads the
 *           token from `#t=` once and keeps it in memory only.
 * Does NOT: take payment (paid directly to the business, ADR-042 §5), or show
 *           the buyer's address or her whole phone (OrderMyDetails.jsx: its last
 *           two digits). A link that no longer opens an
 *           order says so on the page (also when ordering is switched off: the
 *           server answers both with 404); an address with no token is the
 *           site's 404.
 * Related:  app/[locale]/order/[id]/page.js, lib/buyer-order.js
 * History:  MEH-3216 stage 5a (creation); MEH-3616 («הוספה ליומן»); MEH-3620 («כתבו ביקורת» once handed);
 *           MEH-3755 (business link, contact, nav — OrderBusinessLinks.jsx);
 *           MEH-3764 («להזמין שוב» once finished); MEH-3933 (the weekly repeat);
 *           MEH-4008 (the seller's details behind «פרטי המוכר»)
 *           MEH-4005 (an account offer for a guest, OrderAccountOffer.jsx);
 *           MEH-4066 (the business photo beside the headline)
 *           MEH-4111 (one paint: the loader stays until the business read
 *           and sign-in have answered; it carries data-route-loader)
 *           MEH-4199 (the business's prepay link, PrepayButton)
 *           MEH-4773 («הגעתי» / «אאחר קצת» on pickup day, OrderPickupDay)
 *           MEH-4467 (changing an order of a weekly repeat asks: this one, or the coming weeks too)
 */

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { notFound } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { ArrowCounterClockwise, IdentificationCard, Star } from "@phosphor-icons/react";

import MyOrdersButton from "@/components/MyOrdersButton";
import AddToCalendarButton from "@/components/ui/AddToCalendarButton";
import Card from "@/components/ui/Card";
import BusinessLink from "@/components/BusinessLink";
import ImageWithFallback from "@/components/ImageWithFallback";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import { buttonLook } from "@/components/ui/button-look";
import PrepayButton from "@/components/ui/PrepayButton"; // MEH-4199
import RefundNote from "@/components/ui/RefundNote";
import Dialog from "@/components/ui/Dialog";
import InlineMessage from "@/components/ui/InlineMessage";
import revealOnMount from "@/lib/reveal-on-mount";
import ProductThumb from "@/components/ui/ProductThumb";
import SectionHeading from "@/components/ui/SectionHeading";
import Heading from "@/components/ui/Heading";
import { SkeletonList } from "@/components/Skeleton";
import { detailToMessage } from "@/lib/errors";
import { Link, useRouter } from "@/i18n/navigation";
import { trackEvent } from "@/lib/analytics";  // MEH-3794
import { canChangeOrder, canOrderAgain, clearOrderAgain, stashOrderAgain } from "@/lib/order-again";
import { producerPath } from "@/lib/producer-path";
import { acceptChange, buyerRef, cancelOrder, hasSavedLogin, readStatus, reportOrder, statusView, thankBusiness, tokenFromHash } from "@/lib/buyer-order";
import { markOrderRead } from "@/lib/order-read-age";
import { hoursText } from "@/lib/order-late";  // MEH-4035
import { dayLabel, estimateKind, handoverOf, hhmm, rangeEnds, shekelsText, toPayAgorot } from "@/lib/product-orders";
import { orderLineName } from "@/lib/product-variants";  // MEH-3617
import { isolate } from "@/lib/bidi";  // MEH-3978
import { takeOrderSent } from "@/lib/order-sent-mark";
import { playSaveBloom } from "@/lib/save-bloom";
import useOrderLive from "@/lib/use-order-live";
import { useNow } from "@/lib/use-israel-today";
import { useOptionalAuth } from "@/lib/auth-context";  // MEH-4111

// MEH-4066: the business photo beside the headline, drawn at 56px (w-14) as in the «ההזמנות שלי» row.
const THUMB_PX = 56;
const LINE_THUMB_PX = 40;  // MEH-4518: the product photo beside each line
// MEH-4332: how long the change dialog waits for the menu before it lets go.
const NAV_GRACE_MS = 8000;
import OrderBusinessLinks, { OrderNav, useOrderBusiness } from "./OrderBusinessLinks";  // MEH-3755
import OrderBusinessUpdates from "./OrderBusinessUpdates"; // MEH-2526
import OrderMyDetails from "./OrderMyDetails"; // MEH-4467
import OrderRepeatBlock from "./OrderRepeatBlock";  // MEH-3933
import OrderShabbatReminder from "./OrderShabbatReminder"; // MEH-4871
import OrderChangeScope from "./OrderChangeScope";  // MEH-4467
import { AskChangeDialog, ChangeRequestNote, askTitle } from "./OrderAskChange"; // MEH-4467
import { stopRepeatAsBuyer } from "@/lib/order-repeat";
import PunchCard from "@/components/public/PunchCard";
import SellerDetails from "@/components/public/SellerDetails";  // MEH-4008
import OrderAccountOffer from "./OrderAccountOffer";  // MEH-4005
import OrderProgress from "./OrderProgress";  // MEH-4119
import OrderPickupDay from "./OrderPickupDay";  // MEH-4773
import OrderSharePickup from "./OrderSharePickup";  // MEH-4467
import OrderProblemHelp from "./OrderProblemHelp";  // MEH-4118
import OrderClosedNote, { closedBodyKey } from "./OrderClosedNote";  // MEH-4467
import OrderAnswer from "./OrderAnswer";  // MEH-3180
import OrderRemovedItems from "./OrderRemovedItems";
import OrderThanks from "./OrderThanks";  // MEH-4867
import OrderSentTo from "./OrderSentTo";  // MEH-4859

const Skeleton = /** @type {any} */ (SkeletonList);
// MEH-2526: «קבלת עדכונים» under the business row (one stable function).
const renderUpdates = (/** @type {{ id: string, name: string, slug?: string | null }} */ producer) => <OrderBusinessUpdates producer={producer} />;
import CopyButton from "@/components/ui/CopyButton";
import { PARCEL_LEFT, statusWord } from "@/lib/parcel";
import PageTitle from "@/components/ui/PageTitle";
import Notice from "@/components/ui/Notice";
import { hebrewLang } from "@/lib/hebrew-lang";
import { uiNames } from "@/components/ui/UiNames";
import useWeighedLine from "@/lib/use-weighed-line";  // MEH-3962
import { ORDER_ACCEPTED_STATUSES, ORDER_TAKEN_STATUSES } from "@/lib/server-lists";

/** @param {{ start: string, end: string, kind: string, address?: string | null, where?: string | null, open?: boolean }} props
 *   open: a day order whose hour is not agreed yet (MEH-4012) — the day only.
 *   where: MEH-4231, the point or city a pending order asked for. */
function WhenLine({ start, end, kind, address, where, open = false }) {
  const t = useTranslations("order_status");
  const locale = useLocale();
  const { from, until } = rangeEnds(start, end);
  // U+2060 after the dash: «08:00–09:00» never breaks in the middle.
  const values = { day: dayLabel(start, locale), from, until: `\u2060${until}` };
  // MEH-4231: «· {where}», as the confirmed line carries «· {address}».
  const at = where ? ` · ${isolate(where)}` : "";
  // MEH-4293: a parcel has a dispatch day and no hour.
  if (kind.endsWith("_shipping")) return <p data-testid={kind.startsWith("requested_") ? "order-requested" : "order-when"}>{t(kind, { day: values.day })}{at}</p>;
  if (open && kind.startsWith("requested_")) return <p data-testid="order-requested">{t(`${kind}_day`, { day: values.day })}{at}</p>;
  // The place on its own line: beside the hours it broke in the middle on a phone (Sapir 29/12/2026).
  const place = kind === "when_pickup" && address ? <>{" "}<span className="block">{isolate(address)}</span></> : null;
  if (open) return <p data-testid="order-when">{t("when_day", { day: values.day })}{place}</p>;
  // MEH-3960: a pending order shows the time she asked for, with no address.
  if (kind.startsWith("requested_")) return <p data-testid="order-requested">{t(kind, values)}{at}</p>;
  if (kind.startsWith("proposed_")) return <p data-testid="order-proposed-time">{t(kind, values)}</p>;
  if (kind === "when_pickup") return <p data-testid="order-when">{t("when_pickup_no_address", values)}{place}</p>;
  return <p data-testid="order-when">{t("when_delivery", values)}</p>;
}

/** MEH-4035: the business gave a later hour. Only until the order is ready. @param {{ order: any }} props */
function LateNote({ order }) {
  const t = useTranslations("order_status");
  if (!order.late_from || order.status !== "confirmed") return null;
  return (
    <Notice tone="warning" role="status" data-testid="order-late">
      <p className="font-semibold">{t("late", { now: hoursText(handoverOf(order)), was: hoursText(order.late_from) })}</p>
      <p>{t("late_help")}</p>
    </Notice>
  );
}

const lineAgorot = (/** @type {any} */ line) => line.unit_price_agorot * line.qty - (line.discount_agorot ?? 0);

/**
 * Whether each line says its own price: two lines or more (one line's price is
 * the sum under it), and only when they add up to what she pays. A weighed
 * line, or a sum the business changed, would show prices that don't.
 * @param {any} order
 */
function linesAddUp(order) {
  if (order.is_custom || order.items.length < 2 || estimateKind(order.items)) return false;
  const sum = order.items.reduce((/** @type {number} */ total, /** @type {any} */ line) => total + lineAgorot(line), 0);
  return sum === toPayAgorot(order) - (order.delivery_fee_agorot ?? 0);
}

/** Under the headline: a link to the shop when its page can be opened. @param {{ name?: string | null, href?: string | null }} props */
function OrderBusinessName({ name, href }) {
  if (!name) return null;
  if (!href) return <p className="text-sm text-fg-muted truncate own-direction" data-testid="order-business-name">{name}</p>;
  return (
    <BusinessLink href={href} className="tap-area flex w-fit max-w-full text-sm font-medium text-primary hover:underline focus-ring" data-testid="order-business-link">
      <span className="truncate own-direction" data-testid="order-business-name">{name}</span>
    </BusinessLink>
  );
}

/** The number of a parcel that left, to copy into the carrier's site. @param {{ number: string }} props */
function TrackingCard({ number }) {
  const t = useTranslations("order_status");
  return (
    <Card className="flex flex-wrap items-center gap-1" data-testid="order-parcel">
      <p id="order-tracking" className="max-w-[calc(100%-3rem)] break-words text-text" data-testid="order-tracking">{t("tracking", { number: isolate(number) })}</p>
      <CopyButton value={number} testId="order-tracking" describedBy="order-tracking" variant="ghost" iconOnly className="min-w-touch"
        labels={{ copy: t("tracking_copy.copy"), copied: t("tracking_copy.copied"), copyFailed: t("tracking_copy.failed") }} />
    </Card>
  );
}

/** @param {{ order: any, priced: boolean }} props */
function Lines({ order, priced }) {
  const t = useTranslations("order_status");
  const weighed = useWeighedLine();
  const { data: business } = useOrderBusiness(order.producer_id);
  // Sapir 29/12: each line opens its product in the shop. No link for a
  // product deleted since, or a business whose page cannot be opened.
  const shop = business ? producerPath(business) : null;
  // MEH-4389: a custom request has no lines: her guests and what she asked for.
  // Sapir 07/12: her request in one cream block, with the photo she sent.
  if (order.is_custom) {
    const photo = /^https:\/\//.test(order.inspiration_image_url ?? "") ? order.inspiration_image_url : null;
    return (
      <div className="flex items-start gap-3 rounded-lg bg-background-alt p-3 text-sm text-text" data-testid="order-custom">
        {photo && (
          <ImageWithFallback src={photo} alt={t("custom_photo")} width={64} height={64} optimizeWidth={128}
            className="h-16 w-16 shrink-0 rounded-md object-cover" data-testid="order-custom-photo" />
        )}
        <div className="min-w-0 space-y-1">
          <p className="font-semibold">{t("custom_guests", { guests: order.guests ?? 0 })}</p>
          {order.note && <p className="whitespace-pre-line leading-relaxed">{t("custom_text", { note: isolate(order.note) })}</p>}
        </div>
      </div>
    );
  }
  const photos = order.items.some((/** @type {any} */ i) => i.image_url);
  const lineText = (/** @type {any} */ line) => {
    const name = isolate(orderLineName(line));
    return weighed({ ...line, name }) ?? t("line", { qty: line.qty, name });
  };
  return (
    <ul className={`text-sm text-text ${photos ? "space-y-2" : ""}`} data-testid="order-lines">
      {order.items.map((line, index) => (
        <li key={`${line.name}-${index}`} className="relative flex min-h-touch items-center gap-3">
          {/* MEH-4518 (Sapir 09/12, «כן, בשניהם»): each line with the product's
              photo, as in the order sheet she filled (OrderSheetLines). */}
          {photos && <ProductThumb src={line.image_url} name={line.name} px={LINE_THUMB_PX} className="w-10 h-10 rounded-md" initialClassName="text-base" decorative />}
          <span className="min-w-0">
            {shop && line.product_id ? (
              // The link covers the whole row, the photo too.
              <Link href={`${shop}?product=${line.product_id}`} className="font-semibold text-primary hover:underline focus-ring after:absolute after:inset-0" data-testid="order-line-link">{lineText(line)}</Link>
            ) : lineText(line)}
            {line.note && <span className="block text-xs text-fg-muted" data-testid="order-line-note">{t("line_note", { note: isolate(line.note) })}</span>}{/* MEH-4073 */}
            {/* MEH-4866: once handed, how to keep it, in the business's own words. */}
            {line.storage_info && <span className="block text-xs text-fg-muted whitespace-pre-line break-words" data-testid="order-line-storage">{t("line_storage", { text: isolate(line.storage_info) })}</span>}
          </span>
          {priced && <span className="ms-auto shrink-0" data-testid="order-line-price">{t("line_price", { price: shekelsText(lineAgorot(line)) })}</span>}
        </li>
      ))}
    </ul>
  );
}

/**
 * MEH-4467: the deadline the sheet named is said again after sending, next to
 * the cancel button. NBSP keeps date and hour on one line; the RLM stops the
 * NBSP from joining the two numbers into one left-to-right run.
 * @param {{ order: any, show: boolean }} props
 */
function CancelUntil({ order, show }) {
  const t = useTranslations("order_status");
  const locale = useLocale();
  if (!show || !order.cancel_until) return null;
  return (
    <p className="text-sm text-fg-muted" data-testid="order-cancel-until">
      {t(order.status === "confirmed" ? "cancel_until" : "cancel_until_after_confirm", { cutoff: `${dayLabel(order.cancel_until, locale)},\u00a0\u200f${hhmm(order.cancel_until)}` })}
    </p>
  );
}

/**
 * Sapir 29/12: the cancel is a quiet underlined line, last in its card and
 * under its own rule, so a thumb going for the button above does not land on
 * it. Its deadline stays right above it.
 * `onAsk`: another time or address, asked of the business (MEH-4467).
 * @param {{ order: any, showUntil: boolean, busy?: boolean, onCancel: (() => void) | null, onChange?: (() => void) | null, onAsk?: (() => void) | null, label?: string }} props
 */
function CancelRow({ order, showUntil, busy = false, onCancel, onChange = null, onAsk = null, label = "cancel" }) {
  const t = useTranslations("order_status");
  return (
    <div className="border-t border-border pt-3" data-testid="order-cancel-row">
      <CancelUntil order={order} show={showUntil} />
      <div className="-my-2 -mx-3 flex flex-wrap justify-between">
        {onChange && <Button variant="text" size="sm" className="text-link" onClick={onChange} busy={busy} data-testid="order-change">{t("change")}</Button>}
        {onAsk && <Button variant="text" size="sm" className="text-link" onClick={onAsk} busy={busy} data-testid="order-ask-change">{t(`ask_change.${askTitle(order)}`)}</Button>}
        {onCancel && <Button variant="text" size="sm" className="text-link" onClick={onCancel} busy={busy} data-testid="order-cancel">{t(label)}</Button>}
      </div>
    </div>
  );
}

/**
 * What the sum below is made of, when a delivery fee is part of it: the
 * products and the delivery. Without it, food for 40 read as «לתשלום 69»
 * with nothing to explain the difference. A custom request has no lines: its
 * products are the price the business set.
 * @param {{ order: any }} props
 */
function PriceParts({ order }) {
  const t = useTranslations("order_status");
  const fee = order.delivery_fee_agorot ?? 0;
  if (!fee) return null;
  const estimate = estimateKind(order.items) && (order.final_total_agorot ?? null) === null;
  const products = shekelsText(toPayAgorot(order) - fee);
  return (
    <div className="border-t border-border pt-3 text-sm text-text" data-testid="order-price-parts">
      <p>{t(estimate ? "products_sum_estimate" : "products_sum", { total: products })}</p>
      <p>{order.delivery_city ? t("delivery_sum_city", { total: shekelsText(fee), city: isolate(order.delivery_city) }) : t("delivery_sum", { total: shekelsText(fee) })}</p>
    </div>
  );
}

/**
 * What she pays, and what is left of it once the business logged a payment
 * (order.left_to_pay_agorot, the server's answer: MEH-4821).
 * @param {{ order: any }} props
 */
function ToPay({ order }) {
  const t = useTranslations("order_status");
  const total = toPayAgorot(order);
  const words = totalWords(order);
  const left = words === "total_sum" ? 0 : order.left_to_pay_agorot ?? total;
  const settled = left === 0 && total > 0;
  return (
    <div className="border-t border-border pt-3 font-semibold text-text" data-testid="order-total">
      {(settled || left !== total) && <p>{t("total_sum", { total: shekelsText(total) })}</p>}
      {!settled && <p>{t(words, { total: shekelsText(left) })}</p>}
    </div>
  );
}

/** @param {{ order: any, busy: boolean, onAccept: () => void, onCancel: () => void }} props */
function Proposal({ order, busy, onAccept, onCancel }) {
  const t = useTranslations("order_status");
  const locale = useLocale();
  const p = order.proposal;
  // MEH-4467: a new sum or hour says what it replaces, so she can judge it.
  const total = p.total_agorot === null ? null : p.total_agorot + (order.delivery_fee_agorot ?? 0);
  // A custom request had no price before this one, and an estimate is not a sum to quote back.
  const priced = !order.is_custom && !estimateKind(order.items);
  const totalBefore = priced && total !== null && total !== toPayAgorot(order) ? toPayAgorot(order) : null;
  // A day order was asked for by day: only another day replaces it.
  const moved = p.slot_start && order.slot_start && (order.time_coordinated ? dayLabel(p.slot_start, locale) !== dayLabel(order.slot_start, locale) : p.slot_start !== order.slot_start);
  const asked = moved ? order.slot_start : null;
  // MEH-4293: a parcel's proposal names the dispatch day, not an hour.
  const kind = order.fulfilment === "shipping" ? "when_shipping" : order.fulfilment === "delivery" ? "proposed_delivery" : "proposed_pickup";
  return (
    <Card className="space-y-2" data-testid="order-proposal">
      {/* MEH-4012: a day order's proposal carries the hour it is agreed for. */}
      {order.time_coordinated && order.handover_start ? (
        <WhenLine start={order.handover_start} end={order.handover_end} kind={kind} />
      ) : (
        p.slot_start && <WhenLine start={p.slot_start} end={p.slot_end} kind={kind} />
      )}
      {asked && (
        <p className="text-sm text-fg-muted" data-testid="order-proposal-was-time">
          {t("instead_of", {
            value: order.fulfilment === "shipping" || order.time_coordinated ? dayLabel(asked, locale) : `${dayLabel(asked, locale)}, ${isolate(`${hhmm(asked)}–${hhmm(order.slot_end)}`)}`,
          })}
        </p>
      )}
      {p.total_agorot !== null && (
        <p>{t("to_pay", { total: shekelsText(total ?? 0) })}</p>
      )}
      {totalBefore !== null && (
        <p className="text-sm text-fg-muted" data-testid="order-proposal-was-total">{t("instead_of_total", { total: shekelsText(totalBefore) })}</p>
      )}
      {p.note && <p className="text-fg-muted" lang={hebrewLang(p.note)}>{t("business_note", { note: isolate(p.note) })}</p>}
      <ActionRow className="pt-1">
        <Button onClick={onAccept} loading={busy} data-testid="order-accept">{t("accept")}</Button>
      </ActionRow>
      <CancelRow order={order} showUntil={false} busy={busy} onCancel={onCancel} label="cancel_not_fit" />
    </Card>
  );
}

/**
 * MEH-3764: put the finished order's items back in the cart on the business page.
 * @param {{ order: any, primary: boolean }} props
 */
function OrderAgain({ order, primary }) {
  const t = useTranslations("order_again");
  const router = useRouter();
  const go = () => {
    // MEH-3794: status and line count only, never the order, business or account.
    trackEvent("order_again_clicked", { status: order.status, lines: order.items.length });
    stashOrderAgain(order.producer_id, order.items);
    router.push(/** @type {string} */ (producerPath({ id: order.producer_id })));
  };
  return (
    <Button variant={primary ? "primary" : "outlined"} onClick={go} leadingIcon={<ArrowCounterClockwise size={18} aria-hidden="true" />} data-testid="order-again">
      {t("button")}
    </Button>
  );
}

/**
 * What she can do next, right under the status: say thank you, review, order
 * again, or find another business. While she can still send a thank-you, the
 * review and the second order stand beside it. `later`: a parcel still on its
 * way, whose second order waits under this one.
 * @param {{ order: any, later: boolean, review: React.ReactNode, busy: boolean, error: string | null, onThank: () => Promise<boolean> }} props
 */
function OrderNext({ order, later, review, busy, error, onThank }) {
  const t = useTranslations("order_status");
  const again = canOrderAgain(order) && !later;
  const besideThanks = Boolean(review && order.can_thank);
  const ownReview = order.can_thank ? null : review;
  const ownAgain = again && !besideThanks;
  // Not a proposal the buyer left unanswered: there the business did reply.
  const unanswered = order.status === "declined" || (order.status === "expired" && !order.lapsed_proposal);
  return (
    <>
      <OrderThanks order={order} busy={busy} error={error} review={review} again={besideThanks && again ? <OrderAgain order={order} primary={false} /> : null} onThank={onThank} />
      {(unanswered || ownReview || ownAgain) && (
        <ActionRow data-testid="order-next">
          {ownReview}
          {ownAgain && <OrderAgain order={order} primary={!review} />}
          {/* MEH-4821 (Sapir 31/12): the same business first, another one second. */}
          {unanswered && <Link href="/producers" className={buttonLook(again ? "outlined" : "primary", "md")} data-testid="order-others">{t("other_businesses")}</Link>}
        </ActionRow>
      )}
    </>
  );
}

/**
 * MEH-4125: «לשנות את ההזמנה» — the order is cancelled and the business page
 * opens with the same lines in the cart, where she fixes it and sends again.
 * `onlyStop`: the cancel went through and stopping the weekly repeat failed.
 * @param {{ order: any, onlyStop: boolean, onConfirm: (scope: import("./OrderChangeScope").ChangeScope) => void, onClose: () => void, busy: boolean, error: string | null }} props
 */
function ChangeDialog({ order, onlyStop, onConfirm, onClose, busy, error }) {
  const t = useTranslations("order_status");
  const tErr = useTranslations("error");
  const id = "order-change-dialog";
  const [scope, setScope] = useState(/** @type {import("./OrderChangeScope").ChangeScope} */ ("once"));
  return (
    <Dialog labelledBy={id} size="sm" onClose={onClose} testId={id} dismissible={!busy}>
      <div className="space-y-4">
        <Heading level={2} size={4} id={id}>{t(onlyStop ? "change_repeat_failed_title" : "change_confirm")}</Heading>
        {!onlyStop && <p className="text-sm text-fg-muted">{t("change_body")}</p>}
        {!onlyStop && order.repeat === "active" && <OrderChangeScope scope={scope} disabled={busy} onPick={setScope} />}
        {error && <InlineMessage tone="error">{error}</InlineMessage>}
        <ActionRow>
          <Button variant={onlyStop ? "primary" : "danger"} onClick={() => onConfirm(scope)} loading={busy} data-testid="order-change-confirm">{onlyStop ? tErr("retry") : t("change_go")}</Button>
          <Button variant="outlined" onClick={onClose} disabled={busy} data-autofocus>{t("back")}</Button>
        </ActionRow>
      </div>
    </Dialog>
  );
}

/**
 * `headline`: once the order is cancelled the button that opened this is gone,
 * so the focus goes to the words «ההזמנה בוטלה» and the page scrolls to them.
 * @param {{ onConfirm: () => void, onClose: () => void, busy: boolean, error: string | null, headline: () => HTMLElement | null }} props
 */
function CancelDialog({ onConfirm, onClose, busy, error, headline }) {
  const t = useTranslations("order_status");
  const id = "order-cancel-dialog";
  return (
    <Dialog labelledBy={id} size="sm" onClose={onClose} fallbackFocus={headline} testId={id} dismissible={!busy}>
      <div className="space-y-4">
        <Heading level={2} size={4} id={id}>{t("cancel_confirm")}</Heading>
        <p className="text-sm text-fg-muted">{t("cancel_body")}</p>
        {error && <InlineMessage tone="error">{error}</InlineMessage>}
        <ActionRow>
          <Button variant="danger" onClick={onConfirm} loading={busy} data-testid="order-cancel-confirm">{t("cancel_go")}</Button>
          <Button variant="outlined" onClick={onClose} disabled={busy} data-autofocus>{t("back")}</Button>
        </ActionRow>
      </div>
    </Dialog>
  );
}

/** The words beside the sum of the order. @param {any} order */
function totalWords(order) {
  // MEH-4467: once handed over the site cannot know it is still owed.
  if (order.status === "handed") return "total_sum";
  // MEH-3974: until the business sets the final price, the amount is the most she pays.
  return estimateKind(order.items) && (order.final_total_agorot ?? null) === null ? "to_pay_estimate" : "to_pay";
}

/**
 * The hand-over, for her calendar. Not for a parcel: its day is when it leaves, not a meeting (MEH-4293).
 * @param {{ order: any, when: string }} props
 */
function HandoverCalendar({ order, when }) {
  const t = useTranslations("order_status");
  if (order.cant_come || !order.slot_start || !order.slot_end || order.fulfilment === "shipping") return null;
  const pickup = when === "when_pickup";
  return (
    <AddToCalendarButton
      testId="order-add-to-calendar"
      slot={{
        uid: `order-${order.id}`,
        // MEH-4012: the agreed hour of a day order.
        start: handoverOf(order).start,
        end: handoverOf(order).end,
        title: t(pickup ? "calendar_pickup" : "calendar_delivery", { business_name: order.producer_name }),
        location: pickup ? order.pickup_address : null,
        // No URL on purpose: the page opens only with the #t= token, and a
        // calendar file is not a place to keep that secret.
      }}
    />
  );
}

/** @param {{ order: any, onChange: (order: any) => void, refOf: () => object, business?: any, practice?: boolean }} props */
export function OrderStatusView({ order, onChange, refOf, business = null, practice = false }) {
  const t = useTranslations("order_status");
  const tSeller = useTranslations("directory.seller");
  const locale = useLocale();
  const router = useRouter();
  const view = statusView(order, useNow());
  const canReview = order.status === "handed" && Boolean(order.review_url);
  // A parcel is on its way until the server sends its review link (in_hand):
  // until then ordering again waits under this order (docs/page-skeletons/order.md).
  const onItsWay = statusWord(order) === PARCEL_LEFT && !canReview;
  const reviewButton = canReview ? (
    <Button onClick={() => window.location.assign(order.review_url)} leadingIcon={<Star size={18} aria-hidden="true" />} data-testid="order-write-review">
      {t("write_review")}
    </Button>
  ) : null;
  const [state, setState] = useState(
    /** `atThanks`: the thank-you failed; its block says so. Anything else is `refused` below.
     * @type {{ busy?: boolean, error?: string | null, atThanks?: boolean, asking?: boolean, changing?: boolean, stopLeft?: boolean, moving?: boolean, asked?: boolean }} */ ({}),
  );
  // MEH-4125 review: one request at a time, even on a double tap before
  // the re-render that disables the button.
  const inFlight = useRef(false);
  // The order was sent a moment ago, from the sheet: the logo's flower opens
  // once over «נשלחה». Drawn over the page, so nothing here moves.
  const headlineRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  // Her own cancel or accept changed the order: its button, or the window, is
  // gone, and the headline says what happened, so the focus and the screen go
  // there. Not left to the dialog: an iPhone gives a tapped button no focus, so
  // the dialog cannot tell that its opener is gone.
  const moved = useRef(false);
  const windowOpen = Boolean(state.asking || state.changing);
  useEffect(() => {
    if (!moved.current || state.busy || windowOpen) return;
    moved.current = false;
    headlineRef.current?.focus({ preventScroll: true });
    revealOnMount(headlineRef.current);
  }, [order.status, state.busy, windowOpen]);
  const dotRef = useRef(/** @type {HTMLSpanElement | null} */ (null));
  useEffect(() => {
    if (takeOrderSent(order.id)) playSaveBloom(dotRef.current, { variant: "flower" });
  }, [order.id]);
  /** @returns {Promise<boolean>} whether the action went through */
  const run = async (/** @type {(ref: object) => Promise<any>} */ action, { keepOpen = false, atThanks = false } = {}) => {
    if (inFlight.current) return false;
    inFlight.current = true;
    setState((old) => ({ ...old, busy: true, error: null, atThanks }));
    let next;
    try {
      next = await action(refOf());
    } catch (err) {
      setState((old) => ({ ...old, busy: false, error: detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || t("failed") }));
      return false;
    } finally {
      inFlight.current = false;
    }
    onChange(next);
    if (next.status !== order.status) moved.current = true;
    // MEH-4125: «לשנות את ההזמנה» keeps its dialog busy while the menu opens.
    if (!keepOpen) setState({});
    return true;
  };
  const confirmChange = async (/** @type {import("./OrderChangeScope").ChangeScope} */ scope) => {
    // A second tap while the cancel runs must not reach the clear below.
    if (inFlight.current) return;
    if (!stashOrderAgain(order.producer_id, order.items, "change", false, Boolean(order.gift_recipient_name))) {
      setState({ changing: true, error: t("change_no_storage") });
      return;
    }
    // Already cancelled: only the stop below failed, and she tries it again.
    if (order.status !== "cancelled" && !(await run(cancelOrder, { keepOpen: true }))) {
      clearOrderAgain();
      return;
    }
    if (scope === "weekly") {
      // After the cancel: a refused cancel must leave the repeat as it was.
      if (!(await run(stopRepeatAsBuyer, { keepOpen: true }))) {
        setState({ changing: true, stopLeft: true, error: t("change_repeat_failed") });
        return;
      }
      // Marked only once the old repeat is stopped, so there are never two.
      stashOrderAgain(order.producer_id, order.items, "change", true);
    }
    trackEvent("order_change_confirmed", { lines: order.items.length });
    try {
      router.push(/** @type {string} */ (producerPath({ id: order.producer_id })));
      // A transition that never lands must not leave her behind a spinner.
      setTimeout(() => setState({}), NAV_GRACE_MS);
    } catch {
      // The cancel went through: the page shows the cancelled order, and
      // the lines wait in the stash for her next visit to the menu.
      setState({});
    }
  };
  const close = () => {
    if (!state.busy) setState({});
  };
  // Under the buttons that were pressed: at the foot of the page nobody saw it.
  const refused = state.error && !state.asking && !state.changing && !state.atThanks && <InlineMessage tone="error">{state.error}</InlineMessage>;
  const deadline = order.expires_at ? t("day_at", { day: dayLabel(order.expires_at, locale), time: hhmm(order.expires_at) }) : null;
  return (
    <div className="space-y-4" data-testid="order-status" data-status={order.status}>
      {/* MEH-4066: the same business photo as its «ההזמנות שלי» row, beside the
          headline. Decorative: the name beside it is read. The page names
          the business once, here, so the name is the link (Sapir 30/12). */}
      <div className="flex items-center gap-3">
        <span data-testid="order-business-photo" className="shrink-0">
          <ProductThumb src={order.producer_image_url} name={order.producer_name || ""} px={THUMB_PX} className="w-14 h-14 rounded-md" initialClassName="text-xl" decorative />
        </span>
        <div ref={headlineRef} tabIndex={-1} data-testid="order-headline-focus" className="min-w-0 scroll-mt-24 focus:outline-none">
          <SectionHeading size="content" data-testid="order-headline">
            {t(view.headline)}
          </SectionHeading>
          <OrderBusinessName name={order.producer_name} href={business && producerPath(business)} />
        </div>
      </div>
      {/* MEH-4859: who got the request, while it waits. */}
      <OrderSentTo status={order.status} business={business} />
      {/* MEH-4467: her number asked us to stop, so this page is where the answer shows. */}
      {order.whatsapp_off && <p className="text-text" data-testid="order-whatsapp-off">{t("whatsapp_off")}</p>}
      <OrderClosedNote order={order} />
      {/* MEH-4119: where the order is, in four steps. */}
      <OrderProgress status={order.status} fulfilment={order.fulfilment} seen={order.seen_by_business === true} dotRef={dotRef} />
      {/* MEH-3180: «הגעתי», «קיבלתי» or not; drawn only when the server asks. */}
      <OrderAnswer order={order} busy={Boolean(state.busy)} onAnswer={(answer) => run((ref) => reportOrder(ref, answer))} />
      {!view.proposal && refused}
      {/* MEH-3976: the reason the business wrote when it declined or cancelled. */}
      {order.business_note && (
        <p className="text-fg-muted" data-testid="order-business-note">{t("business_note", { note: isolate(order.business_note) })}</p>
      )}
      {order.refund_note && (
        <p className="text-text"><RefundNote name={order.producer_name} testId="order-refund-note" /></p>
      )}
      {/* MEH-3620: the business's verified-review link, sent only once handed.
          MEH-4467: right under the status, not below the business and the seller.
          MEH-4867: beside the thank-you while she can still send one. */}
      {order.punch_card && <PunchCard name={order.producer_name} card={order.punch_card} />}
      <OrderNext order={order} later={onItsWay} review={reviewButton} busy={Boolean(state.busy)} error={state.atThanks ? (state.error ?? null) : null} onThank={() => run(thankBusiness, { atThanks: true })} />
      {order.gift_recipient_name && <p className="text-text" data-testid="order-gift-for">{t("gift.for", { name: isolate(order.gift_recipient_name) })}</p>}
      {view.requested && order.slot_start && order.slot_end && (
        <WhenLine start={handoverOf(order).start} end={handoverOf(order).end} kind={view.requested} where={view.requestedWhere} open={handoverOf(order).open} />
      )}
      {view.proposal && <p className="text-fg-muted" data-testid="order-proposal-pending">{uiNames(deadline ? t("proposal_until", { deadline }) : t("proposal_pending"))}</p>}
      {view.waiting && deadline && <p className="text-fg-muted">{t("waiting", { deadline })}</p>}
      <LateNote order={order} />
      {/* Sapir 29/12/2026: the page is cards of one width, by what she came for:
          when and where with the code, what she ordered and the sum, the business, help. */}
      {(view.when || (view.code && order.fulfilment !== "shipping")) && (
        <Card className="space-y-3" data-testid="order-handover">
          {/* First: the time under it is the one she said she can't make. */}
          {order.cant_come && order.fulfilment === "pickup" && ORDER_ACCEPTED_STATUSES.includes(order.status) && (
            <p className="font-semibold text-text" data-testid="order-cant-come">{t("cant_come")}</p>
          )}
          {view.when && (
            <WhenLine start={handoverOf(order).start} end={handoverOf(order).end} kind={view.when} address={order.pickup_private_address || order.pickup_address} open={handoverOf(order).open} />
          )}
          {/* MEH-4467: what she asked to change, right under the time it is about. */}
          <ChangeRequestNote order={order} sentNow={state.asked} />
          {/* MEH-4467 (Sapir 02/01/2027): a home business's own address replaces the town once she confirmed. */}
          {/* MEH-3593: the place's «הוראות איסוף», under the line that names it (the API sends none for an approximate place). */}
          {view.when === "when_pickup" && order.pickup_address && order.pickup_note && (
            <p className="text-fg-muted" data-testid="order-pickup-note">{t("pickup_note", { note: isolate(order.pickup_note) })}</p>
          )}
          {view.when === "when_pickup" && <OrderNav address={order.pickup_navigation_address} />}
          {/* MEH-4293: nobody meets a parcel, so its hand-over code has no use. */}
          {view.code && order.fulfilment !== "shipping" && (
            <div className="border-t border-border pt-3 text-center" data-testid="order-code">
              <p className="text-3xl font-bold tracking-widest text-text" dir="ltr">{order.pickup_code}</p>
              <p className="text-sm text-fg-muted">{t(order.fulfilment === "delivery" ? "code_delivery" : "code")}</p>
            </div>
          )}
          {/* One pair under the code, one width (Sapir 29/12/2026). Alone on a computer, a button keeps its own width. */}
          <ActionRow className="empty:hidden sm:w-full sm:[&>:only-child]:justify-self-start" data-testid="order-pickup-actions">
            {view.when && <HandoverCalendar order={order} when={view.when} />}
            {/* MEH-4467: someone else collects it: the code and the details, ready to send. Not in the
                owner's practice: its code is made up. */}
            {!practice && <OrderSharePickup order={order} />}
          </ActionRow>
          {/* MEH-3593: after the code, in the order she does it: says the code, then checks the bag. */}
          {view.check && <p className="text-fg-muted" data-testid="order-check">{t(view.check)}</p>}
          {/* MEH-4773: on pickup day, a ready WhatsApp message to the business.
              In the card: it is about this pickup, not a part of its own. */}
          <OrderPickupDay order={order} />
        </Card>
      )}
      {view.tracking && <TrackingCard number={view.tracking} />}
      {view.proposal && (
        <Proposal order={order} busy={Boolean(state.busy)} onAccept={() => run(acceptChange)} onCancel={() => setState({ asking: true })} />
      )}
      {view.proposal && refused}
      <Card className="space-y-3" data-testid="order-summary">
        <div>
          <SectionHeading size="tool">{t("your_items")}</SectionHeading>
          {order.status !== "pending" && order.created_at && (
            <p className="text-sm text-fg-muted" data-testid="order-placed">{t("placed", { day: dayLabel(order.created_at, locale) })}</p>
          )}
        </div>
        <Lines order={order} priced={view.toPay && linesAddUp(order)} />
        {/* MEH-4467: what the business marked «נגמר» after she ordered. */}
        <OrderRemovedItems items={order.removed_items} />
        {view.toPay && <PriceParts order={order} />}
        {view.toPay && <ToPay order={order} />}
        {/* MEH-4199: the business's own prepay link, while the order is owed for
            at its final amount (the server decides: product_order_views.order_prepay_link). */}
        {order.prepay_link && (
          <PrepayButton link={order.prepay_link} timing={order.prepay_timing} code={order.pickup_code} align="start" testId="order-prepay" />
        )}
        {/* MEH-4467: her name, the end of her phone and her note, while it is open. */}
        <OrderMyDetails order={order} />
        {/* Sapir 29/12: changing and cancelling sit with the order itself. */}
        {!view.proposal && (view.cancel === "cancel" || order.can_ask_change) && (
          <CancelRow
            order={order}
            showUntil={view.cancel === "cancel"}
            onCancel={view.cancel === "cancel" ? () => setState({ asking: true }) : null}
            onChange={view.cancel === "cancel" && canChangeOrder(order) ? () => setState({ changing: true }) : null}
            onAsk={order.can_ask_change ? () => setState({ moving: true }) : null}
          />
        )}
        {view.cancel === "too_late" && <p className="text-sm text-fg-muted">{t("too_late")}</p>}
      </Card>
      {/* MEH-3933: the weekly repeat this order belongs to, and its stop. */}
      <OrderRepeatBlock order={order} onChange={onChange} refOf={refOf} />
      {/* MEH-3755: the business page and its contact button. */}
      <OrderBusinessLinks
        producerId={order.producer_id}
        updates={renderUpdates}
        customerName={order.customer_name}
        day={order.slot_start ? dayLabel(order.slot_start, locale) : null}
      >
        {/* MEH-4118: the business first, then us — closed until she asks. */}
        <OrderProblemHelp producerId={order.producer_id} />
        {/* MEH-4467: how to cancel after receiving, in writing (Consumer Protection Law s.14ג(ב)).
            Once the business took the order; the confirmation email says the same words. */}
        {ORDER_TAKEN_STATUSES.includes(order.status) && (
          <p className="py-3 text-sm text-fg-muted" data-testid="order-return-terms">{t("return_terms")}</p>
        )}
        {/* MEH-4008: the seller's details again after the order — the link in the WhatsApp confirmation opens this page. */}
        {order.seller_id_number && (
          <SellerDetails name={order.producer_name} number={order.seller_id_number} city={order.seller_city} address={order.seller_address} intro={null} className="text-sm text-fg-muted" testId="order-seller" rowIcon={<IdentificationCard size={20} className="shrink-0 text-primary" aria-hidden="true" />}>
            <p>{tSeller("not_a_party")}</p>
          </SellerDetails>
        )}
      </OrderBusinessLinks>
      {onItsWay && canOrderAgain(order) && (
        <ActionRow data-testid="order-next"><OrderAgain order={order} primary={false} /></ActionRow>
      )}
      {/* MEH-4871: next week's order, so after everything about this one: its
          lines, its sum and its business. */}
      <OrderShabbatReminder order={order} />
      {/* MEH-4005: a guest is offered an account, last, once the order is in hand. */}
      <OrderAccountOffer producerId={order.producer_id} />
      {state.changing && (
        <ChangeDialog
          order={order}
          onlyStop={Boolean(state.stopLeft)}
          busy={Boolean(state.busy)}
          error={state.error ?? null}
          onClose={close}
          onConfirm={confirmChange}
        />
      )}
      {state.moving && (
        <AskChangeDialog
          order={order}
          refOf={refOf}
          onClose={() => setState({})}
          onDone={(next) => {
            onChange(next);
            setState({ asked: true });
          }}
        />
      )}
      {state.asking && (
        <CancelDialog
          busy={Boolean(state.busy)}
          error={state.error ?? null}
          onClose={() => setState({})}
          onConfirm={() => run(cancelOrder)}
          headline={() => headlineRef.current}
        />
      )}
    </div>
  );
}

/** @param {{ orderId: string }} props */
export default function OrderStatusClient({ orderId }) {
  const t = useTranslations("order_status");
  // A ref, not state: the body is read from the hash once, in the effect, and
  // nothing renders from it (react-hooks/set-state-in-effect).
  const ref = useRef(/** @type {object | null} */ (null));
  const [order, setOrder] = useState(/** @type {any} */ (null));
  const [missing, setMissing] = useState(false);
  const [inactive, setInactive] = useState(false);
  const [failed, setFailed] = useState(false);

  // MEH-4543: Next scrolls to a hash's element and, when there is none (the
  // `#t=` token is not one), leaves the scroll where the last page had it
  // (layout-router.js: «A missing hash target is still a handled scroll
  // intent»). From the order sheet that was the business page's footer. A
  // child's layout effect runs before Next's scroll handler, which then has
  // nothing to do.
  useLayoutEffect(() => {
    if (tokenFromHash(window.location.hash)) window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    const body = buyerRef(orderId, tokenFromHash(window.location.hash));
    ref.current = body;
    let live = true;
    const asked = Date.now();
    readStatus(body)
      .catch(async (/** @type {any} */ err) => {
        // MEH-4122: a link older than the token's month is dead, but an order
        // of her own account still opens by id. Only with a saved login: a
        // guest's id read would 401 and end a session she never had.
        if (!body.token || err?.response?.status !== 404 || !hasSavedLogin()) throw err;
        const byId = buyerRef(orderId, null);
        const read = await readStatus(byId);
        ref.current = byId;
        return read;
      })
      .then((read) => live && setOrder(markOrderRead(read, asked)))
      .catch((/** @type {any} */ err) => {
        if (!live) return;
        const code = err?.response?.status;
        // 404 on a link with its token: it closed a month ago, or was copied
        // wrong. The rest (401 no token and not signed in, 422) is not an order.
        if (code === 404 && body.token) setInactive(true);
        else if (code && code < 500 && code !== 429) setMissing(true);
        else setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [orderId]);

  // MEH-4111: the view paints once, when everything in it has answered. The
  // business block (its own read) and the account offer (sign-in) used to
  // land after the order and push what was below them down. A failed
  // business read counts as answered: the block then shows nothing.
  const business = useOrderBusiness(order?.producer_id ?? null);
  const auth = /** @type {any} */ (useOptionalAuth());
  const answered = Boolean(order) && !business.isLoading && !auth?.loading;
  // Once shown it stays: after a business read that failed, the block below
  // asks again when it appears, SWR says «loading», and the page went back to
  // its loader for a moment.
  const [shownId, setShownId] = useState(/** @type {string | null} */ (null));
  if (answered && shownId !== orderId) setShownId(orderId);
  const ready = Boolean(order) && (answered || shownId === orderId);

  // The business answered while the page is open: the page changes by itself,
  // and a screen reader hears the new headline.
  const [news, setNews] = useState("");
  useOrderLive(ready ? order : null, () => ref.current, (fresh) => {
    // MEH-4467: the business answered her request, or moved the order on without.
    const answer = fresh.change_request?.status;
    const answered = ["accepted", "declined"].includes(answer) && order.change_request?.status !== answer ? t(`ask_change.${answer}`) : "";
    if (fresh.status !== order.status) {
      const said = [t(statusView(fresh).headline).replace(/\.$/, ""), answered].filter(Boolean).join(". ");
      // MEH-4467: these headlines do not carry the whole message.
      const body = closedBodyKey(fresh);
      setNews(body ? `${said.replace(/\.$/, "")}. ${t(body)}` : said);
    } else if (answered) setNews(answered);
    setOrder(fresh);
  });

  // Her own cancel or accept: the last news is over.
  const showOwn = (/** @type {any} */ next) => {
    setNews("");
    setOrder(markOrderRead(next));
  };

  if (missing) notFound();
  if (inactive)
    return (
      <div className="max-w-xl mx-auto px-4 py-8 space-y-6" data-testid="order-link-inactive">
        <PageTitle kind="tool">{t("title")}</PageTitle>
        <p className="leading-relaxed text-text">
          {uiNames(t.rich("link_inactive", {
            orders: (chunks) => chunks, // the button under the text is the way there
          }))}
        </p>
        <MyOrdersButton />
      </div>
    );
  return (
    <div className="max-w-xl mx-auto px-4 py-8 space-y-6" data-testid="order-status-page">
      <PageTitle kind="tool">{t("title")}</PageTitle>
      <p role="status" className="sr-only" data-testid="order-news">{news}</p>
      {failed && <InlineMessage tone="error">{t("failed")}</InlineMessage>}
      {/* data-route-loader: the footer waits while this shows (MEH-3878, globals.css). */}
      {!ready && !failed && (
        <div data-route-loader="">
          <Skeleton count={2} testId="order-status-loading" />
        </div>
      )}
      {ready && <OrderStatusView order={order} onChange={showOwn} refOf={() => /** @type {object} */ (ref.current)} business={business.data} />}
    </div>
  );
}
