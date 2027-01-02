// @ts-check
"use client";

/**
 * Module:   OrderCard
 * Purpose:  One on-site order as the business sees it: who, what, when, how
 *           much, and the actions its status allows.
 * Touches:  nothing directly — the actions go through OrderActions.
 * Does NOT: decide which moves are legal (the server's state machine does;
 *           a refused move comes back as a Hebrew 409 and is shown inline).
 * Related:  lib/product-orders.js (formatting), OrderActions.jsx
 * History:  MEH-3316 (creation; stage 4 of MEH-3216); MEH-3216 gaps
 *           («וואטסאפ ללקוח» next to the phone); MEH-3933 («הזמנה קבועה»);
 *           MEH-4033 («היסטוריית ההזמנה» at the foot);
 *           MEH-3971 (the delivery city beside the street);
 *           MEH-4038 («הערה פנימית», OwnerNoteField);
 *           MEH-4205 (the pickup point or delivery zone under the slot);
 *           MEH-3962 («לא שולם» badge, OrderPaidControl);
 *           MEH-4200 («נוספה ידנית» badge); MEH-4389 (a custom request:
 *           its badge, guests, request text and photo, no «0 ₪»);
 *           MEH-4518 (Sapir 09/12, «לבנות כמו בהדמיה»: the total beside the
 *           name, one status pill and a muted meta line in place of a row of
 *           look-alike badges, the lines in a cream block with a 40px photo
 *           of each product, the contact as two round icons,
 *           and quick replies / private note / history as one footer bar);
 *           MEH-4858 (a pending card on screen tells the buyer it was seen)
 */

import { RowAction } from "@/components/ui/ActionButton";
import { LABEL, surfaceLook } from "@/components/ui/surface-look";
import Box from "@/components/ui/Box";
import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useLocale, useTranslations } from "next-intl";
import { CaretDown, Clock, Phone, WhatsappLogo } from "@phosphor-icons/react";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import OpenCaret from "@/components/ui/OpenCaret";
import Card from "@/components/ui/Card";

import Link from "@/components/ui/Link";
import ImageWithFallback from "@/components/ImageWithFallback";
import ProductThumb from "@/components/ui/ProductThumb";
import { getWhatsAppHref } from "@/lib/utils";
import OrderQuickReplies from "@/components/dashboard/orders/OrderQuickReplies";
import { telHref } from "@/lib/contact-method";
import { addressLine } from "@/lib/address-line";
import { dayLabel, estimateKind, handoverOf, hhmm, localPhone, nothingOwed, totalKey, rangeEnds, shekelsText, toPayAgorot } from "@/lib/product-orders";
import { canEditLines } from "@/lib/order-edit";  // Refs MEH-3962
import { isolate } from "@/lib/bidi";  // MEH-3978
import { placeOnce } from "@/lib/pickup-point-name"; // MEH-4467
import OrderActions from "./OrderActions";
import OrderEditDialog from "./OrderEditDialog";
import OrderEditResult from "./OrderEditResult";
import OrderLate from "./OrderLate";  // MEH-4035
import useLineText from "./use-line-text";
import OrderRepeatControl from "./OrderRepeatControl";  // MEH-3933
import OrderHistory from "./OrderHistory";  // MEH-4033
import OrderTracking from "./OrderTracking";  // MEH-4467
import OwnerNoteField from "./OwnerNoteField";  // MEH-4038
import { useInPractice } from "@/lib/practice-order";  // MEH-4882
import { saveOrderNote } from "@/lib/owner-notes";
import ExternalLink from "@/components/ui/ExternalLink";
import OrderPaidControl, { hasPayment } from "./OrderPaidControl";  // MEH-3962
import OrderPunchGift from "./OrderPunchGift";
import { isOwed } from "@/lib/order-paid";  // MEH-3962
import { isParcel, statusWord } from "@/lib/parcel";  // MEH-4467
import { REPEAT_FROM } from "@/lib/order-customers";  // Refs MEH-3962
import OrderMarginLine from "./OrderMarginLine";  // MEH-3962
import OrderChangeRequest from "./OrderChangeRequest";  // MEH-4467
import OrderArrivalLine from "./OrderArrivalLine";  // Sapir 15-16/12, Refs MEH-4467
import GiftFacts from "@/components/dashboard/orders/GiftFacts"; // MEH-4876
import RunsOutLine from "@/components/dashboard/orders/RunsOutLine"; // MEH-4875
import useOrderSeen from "@/lib/use-order-seen";  // MEH-4858
import { uiNames } from "@/components/ui/UiNames";

const HTTPS = /^https:\/\//;
const THUMB_PX = 64;
const LINE_THUMB_PX = 40;  // MEH-4821: each line's product photo (Sapir 01/01/2027)

/**
 * MEH-4389: a custom request has no lines: what was asked, for how many, and
 * the buyer's own photo if she sent one.
 * @param {{ order: any }} props
 */
function CustomRequestLines({ order }) {
  const t = useTranslations("dashboard.producer.orders.card");
  // Only an https URL becomes a link (the server stores the buyer's own upload).
  const photo = HTTPS.test(order.inspiration_image_url ?? "") ? order.inspiration_image_url : null;
  // MEH-4389 (Sapir 07/12, «ברור, יפה ונוח»): the request in one cream block,
  // her photo as a thumbnail she can open, not a text link to guess at.
  return (
    <Box tone="sand" corner="card" bare className="flex items-start gap-3 p-3" data-testid="order-custom">
      {photo && (
        <Link href={photo} target="_blank" rel="noopener noreferrer nofollow"
          className="shrink-0 overflow-hidden rounded-md" aria-label={t("custom_photo")} data-testid="order-custom-photo">
          <ImageWithFallback src={photo} alt={t("custom_photo")} width={THUMB_PX} height={THUMB_PX} optimizeWidth={THUMB_PX * 2} className="h-16 w-16 object-cover" />
        </Link>
      )}
      <div className="min-w-0 space-y-1 text-sm text-text">
        <p className="font-semibold">{t("custom_guests", { guests: order.guests ?? 0 })}</p>
        {order.note && <p className="whitespace-pre-line leading-relaxed" data-testid="order-custom-note">{t("custom_note", { note: isolate(order.note) })}</p>}
      </div>
    </Box>
  );
}

/**
 * What was ordered, and on an order that was taken on the way to change it,
 * with what the last change did under it.
 * @param {{ order: any, onChanged: (order: any) => void }} props
 */
function OrderLines({ order, onChanged }) {
  const [editing, setEditing] = useState(false);
  const [before, setBefore] = useState(/** @type {any} */ (null));
  if (order.is_custom) return <CustomRequestLines order={order} />;
  const done = (/** @type {any} */ updated) => {
    setEditing(false);
    setBefore(order);
    onChanged(updated);
  };
  return (
    <>
      <ItemLines order={order} onEdit={canEditLines(order) ? () => setEditing(true) : undefined} />
      {before && <OrderEditResult before={before} order={order} onClose={() => setBefore(null)} />}
      {editing && <OrderEditDialog order={order} onClose={() => setEditing(false)} onDone={done} />}
    </>
  );
}

/** The history is read once per open card, so an edit or a new status reads it again. @param {any} order */
const historyKey = (order) => [order.status, order.slot_start, order.handover_start, order.delivery_address, order.final_total_agorot, ...order.items.map((/** @type {any} */ l) => `${l.id}:${l.qty}`)].join();

/** Whether any line has a product photo: a text-only order gets no empty boxes. @param {any[]} items */
const anyPhoto = (items) => items.some((item) => HTTPS.test(item?.image_url ?? ""));

/**
 * `onEdit`: «לשנות» in the block's corner, on the thing it changes.
 * @param {{ order: any, onEdit?: () => void }} props
 */
function ItemLines({ order, onEdit }) {
  const tEdit = useTranslations("dashboard.producer.orders.edit");
  const lineText = useLineText();
  const tStatus = useTranslations("order_status");  // MEH-4073: one «הערה: {note}» key for business and buyer
  const photos = anyPhoto(order.items);
  return (
    // Wraps, so with enlarged text «לשנות» goes under the list instead of squeezing it.
    <Box tone="sand" corner="card" bare className="flex flex-wrap items-start gap-3 p-3">
      <ul className="min-w-0 flex-1 basis-24 text-sm text-text space-y-0.5" data-testid="order-lines">
        {order.items.map((line, index) => (
          <li key={`${line.name}-${index}`} className={photos ? "flex items-center gap-3 py-1" : ""}>
            {photos && <ProductThumb src={HTTPS.test(line.image_url ?? "") ? line.image_url : null} name={line.name} px={LINE_THUMB_PX} className={`${surfaceLook("line", "row")} h-10 w-10`} initialClassName="text-base" decorative />}
            <span className="min-w-0">{lineText(line)}
            {line.note && <span className="block text-xs text-fg-muted" data-testid="order-line-note">{tStatus("line_note", { note: isolate(line.note) })}</span>}{/* MEH-4073 */}
            </span>
          </li>
        ))}
      </ul>
      {onEdit && (
        <RowAction action="edit" className="ms-auto self-start" onClick={onEdit} label={tEdit("button_label")} data-testid="order-edit-open" />
      )}
    </Box>
  );
}

/** MEH-4389: a custom request owes nothing until a price: «0 ₪» would mislead. @param {any} order */
export function isUnpriced(order) {
  return order.is_custom && order.status === "pending";
}

/** MEH-4518: the total, at the end of the name row. @param {{ order: any }} props */
function OrderTotal({ order }) {
  const t = useTranslations("dashboard.producer.orders.card");
  if (isUnpriced(order) || nothingOwed(order)) return null;
  const fee = order.delivery_fee_agorot ?? 0;
  // MEH-4389: a proposed custom price is shown until the buyer accepts it.
  const proposed = order.is_custom && order.status === "change_proposed" ? order.proposal?.total_agorot ?? null : null;
  return (
    <p className="max-w-full font-bold text-text" data-testid="order-total">
      {/* MEH-4467: where nothing is owed it is the order's sum, not «לתשלום». */}
      {t(totalKey(order), { total: shekelsText(proposed !== null ? proposed + fee : toPayAgorot(order)) })}
    </p>
  );
}

/** @param {{ order: any }} props */
function OrderFacts({ order }) {
  const t = useTranslations("dashboard.producer.orders.card");
  const fee = order.delivery_fee_agorot ?? 0;
  return (
    <div className="text-sm text-fg-muted space-y-1 empty:hidden">
      {/* MEH-4389: the one thing she has to do, in a warm strip of its own. */}
      {isUnpriced(order) && (
        <p className={`${surfaceLook("warning", "row", "none")} inline-flex px-2.5 py-1 font-semibold text-warning-800`} data-testid="order-total">
          {t("custom_no_price")}
        </p>
      )}
      {fee > 0 && !nothingOwed(order) && <p>{t("delivery_fee", { fee: shekelsText(fee) })}</p>}
      <OrderMarginLine margin={order.margin} />
      {order.has_estimate && !order.is_custom && (order.final_total_agorot ?? null) === null && (
        <p>{t(estimateKind(order.items) === "range" ? "estimate_range" : "estimate")}</p>
      )}
      {/* MEH-3971: the city too — she may deliver to several. */}
      {order.delivery_address && <p data-testid="order-address">{t("address", { address: isolate(addressLine(order.delivery_address, order.delivery_city)) })}</p>}
      <GiftFacts order={order} />
      <RunsOutLine order={order} />
      {order.note && !order.is_custom && <p>{t("note", { note: isolate(order.note) })}</p>}
      {order.age_declared && <p>{t("age")}</p>}
    </div>
  );
}

/**
 * MEH-4518: one pill tone per stage, so the status reads before its word.
 * New and waiting on the buyer → warm; ready → green; ended → quiet. The usual
 * state (taken on, handed over) is a dot and a word with no fill, so a pill
 * marks what stands out (docs/DESIGN.md «Status pills», MEH-4467).
 */
const STATUS_TONE = {
  pending: "warm",
  change_proposed: "warm",
  confirmed: "usual",
  ready: "green",
  handed: "usual",
};
const TONE_CLASSES = {
  warm: { pill: `${surfaceLook("warning", "round", "none")} ${LABEL.sm} text-warning-800`, dot: "bg-warning-500" },
  green: { pill: `${surfaceLook("green", "round", "none")} ${LABEL.sm} text-green-700`, dot: "bg-primary" },
  quiet: { pill: `${surfaceLook("sand", "round", "none")} ${LABEL.sm} text-fg-muted`, dot: "bg-fg-muted" },
  usual: { pill: "font-medium text-fg-muted", dot: "bg-primary" },
};

/** @param {{ order: any }} props */
function StatusPill({ order }) {
  const { status } = order;
  const t = useTranslations("dashboard.producer.orders");
  const tone = TONE_CLASSES[/** @type {keyof typeof STATUS_TONE} */ (status) in STATUS_TONE ? STATUS_TONE[/** @type {keyof typeof STATUS_TONE} */ (status)] : "quiet"];
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap text-compact ${tone.pill}`}
      data-testid="order-status"
    >
      <span className={`h-2 w-2 shrink-0 rounded-full ${tone.dot}`} aria-hidden="true" />
      {t(`status.${statusWord(order)}`)}
    </span>
  );
}

/**
 * MEH-4518: what else is true of the order, as one muted line («הזמנה
 * קבועה · נוספה ידנית») instead of a row of badges that look like the status.
 * @param {{ order: any }} props
 */
function OrderMeta({ order }) {
  const t = useTranslations("dashboard.producer.orders");
  const tRepeat = useTranslations("order_repeat");
  const parts = [
    // MEH-4389: asked for outside the list, answered with a price.
    order.is_custom && <span key="custom" data-testid="order-custom-badge">{t("card.custom_badge")}</span>,
    // MEH-3933: an order of a weekly repeat.
    order.repeat && (
      <span key="repeat" data-testid="order-repeat-badge">{tRepeat(order.repeat === "active" ? "badge" : "badge_stopped")}</span>
    ),
    // Refs MEH-3962 (Cake it): she ordered before; the count matches «הלקוחות שלכם».
    order.customer_orders >= REPEAT_FROM && (
      <span key="repeat-customer" data-testid="order-repeat-customer">{t("customers.repeat_count", { count: order.customer_orders })}</span>
    ),
    // MEH-4769: her «לא הגיעו» with this business in the last year.
    order.customer_no_shows > 0 && (
      <span key="no-shows" className="font-semibold text-warning-700" data-testid="order-customer-no-shows">{t("customers.no_show_count", { count: order.customer_no_shows })}</span>
    ),
    // MEH-4200: the business added it itself; the site sends it nothing.
    order.source === "owner" && <span key="manual" data-testid="order-manual-badge">{t("manual_badge")}</span>,
    // MEH-2109: sent from an AI assistant (the customer MCP), named by the app.
    order.via_app && <span key="via-app" data-testid="order-via-app">{t("via_app_badge", { app: order.via_app })}</span>,
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return (
    <p className="text-xs text-fg-muted break-words" data-testid="order-meta">
      {parts.flatMap((part, index) => (index === 0 ? [part] : [<span key={`sep-${index}`} aria-hidden="true"> · </span>, part]))}
    </p>
  );
}

/**
 * What the business offered instead, while the customer decides: the time,
 * and the sum when it changed. The status pill says who is waited for.
 * @param {{ order: any }} props
 */
function Proposed({ order }) {
  const t = useTranslations("dashboard.producer.orders.card");
  const locale = useLocale();
  const p = order.proposal;
  // As the buyer reads it: a day order's proposal carries its hour on the order
  // (MEH-4012), and a parcel has a day to send it, no hour (MEH-4293).
  const day = order.time_coordinated && order.handover_start;
  const [start, end] = day ? [order.handover_start, order.handover_end] : [p?.slot_start, p?.slot_end];
  const ends = start && end && order.fulfilment !== "shipping" ? rangeEnds(start, end) : null;
  const when = start ? [dayLabel(start, locale), ends && `${ends.from}–${ends.until}`].filter(Boolean).join(", ") : null;
  const total = (p?.total_agorot ?? null) !== null ? t("total_paid", { total: shekelsText(p.total_agorot + (order.delivery_fee_agorot ?? 0)) }) : null;
  const offered = [when, total].filter(Boolean).join(". ");
  if (!offered) return <p className="text-sm text-fg-muted">{t("proposal_sent")}</p>;
  return <p className="text-sm font-medium text-text" data-testid="order-proposed">{t("proposed", { offered })}</p>;
}

/** @param {{ order: any, hideStatus: boolean, onChanged: (order: any) => void }} props */
function OrderHead({ order, hideStatus, onChanged }) {
  const practice = useInPractice();
  const t = useTranslations("dashboard.producer.orders");
  const tWindows = useTranslations("dashboard.producer.orders.windows");
  const locale = useLocale();
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-start justify-between gap-x-3">
        <p className="min-w-0 flex-1 basis-32 break-words text-lg font-bold leading-tight text-text">{order.customer_name}</p>
        <OrderTotal order={order} />
      </div>
      {/* MEH-4035: «מתעכבים?» on the hour it changes, as «לשנות» is on the products. */}
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <p className="flex items-center gap-1.5 text-sm font-medium text-text" data-testid="order-slot">
          <Clock size={16} className="shrink-0 text-primary" aria-hidden="true" />
          <span>
            {/* MEH-4012: a day order shows its agreed hour, or «השעה בתיאום». */}
            {/* MEH-4293: a parcel has a day to send it, no hour. */}
            {order.fulfilment === "shipping"
              ? t("card.slot_shipping", { day: dayLabel(order.slot_start, locale) })
              : handoverOf(order).open
              ? t("card.slot_day", { kind: tWindows(order.fulfilment), day: dayLabel(order.slot_start, locale) })
              : t("card.slot", {
                  kind: tWindows(order.fulfilment),
                  day: dayLabel(order.slot_start, locale),
                  ...rangeEnds(handoverOf(order).start, handoverOf(order).end),
                })}
          </span>
        </p>
        {!practice && <OrderLate order={order} onChanged={onChanged} />}
      </div>
      {/* MEH-4205: the owner view sends place_label only when it tells orders apart (order_places.only_places) */}
      {order.place_label && (
        <p className="text-sm text-fg-muted" data-testid="order-place">
          {t(order.fulfilment === "delivery" ? "card.place_delivery" : "card.place_pickup", { place: isolate(placeOnce(order.place_label)) })}
        </p>
      )}
      {/* Sapir 15-16/12: what the buyer answered to the day-before WhatsApp. Its own
          line under the time (not beside «מאושרת», which read as a second approval). */}
      <OrderArrivalLine order={order} />
      {/* MEH-4467: neither WhatsApp nor an email got to the buyer (backend product_order_reach). */}
      {order.buyer_not_reached && (
        <p className="text-sm font-semibold text-warning-800" data-testid="order-buyer-not-reached">{t("buyer_not_reached")}</p>
      )}
      {/* MEH-3180: marked «לא הגיע», and the buyer wrote that she came. */}
      {order.buyer_says_came && (
        <p className="text-sm font-semibold text-warning-800" data-testid="order-buyer-says-came">{uiNames(t(order.fulfilment === "delivery" ? "buyer_says_came_delivery" : "buyer_says_came"))}</p>
      )}
      {/* MEH-4867: the buyer's private thank-you. */}
      {order.thanked_at && (
        <p className="text-sm font-semibold text-primary" data-testid="order-thanked">{t("thanked")}</p>
      )}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 empty:hidden">
        {!hideStatus && <StatusPill order={order} />}
        {/* MEH-3962: taken on and not marked paid. A quiet pill: red is for
            what deletes or cancels. */}
        {!practice && isOwed(order) && <span className="inline-flex" data-testid="order-unpaid-badge"><Badge>{t("paid.unpaid")}</Badge></span>}
        <OrderMeta order={order} />
      </div>
    </div>
  );
}

const ROUND_ICON =
  `${surfaceLook("white", "round")} inline-flex size-touch shrink-0 items-center justify-center text-primary focus-ring`;

/** Phone and WhatsApp as two round icons, beside the next step. @param {{ order: any }} props */
function ContactIcons({ order }) {
  const t = useTranslations("dashboard.producer.orders.card");
  return (
    <span className="flex gap-2">
      <ExternalLink href={telHref(`+${order.customer_phone}`) || undefined} className={ROUND_ICON} aria-label={t("phone")} data-testid="order-phone">
        <Phone size={20} aria-hidden="true" />
      </ExternalLink>
      <ExternalLink
        href={getWhatsAppHref(order.customer_phone)}
        newTab
        className={ROUND_ICON}
        data-testid="order-whatsapp"
      >
        <WhatsappLogo size={20} aria-hidden="true" />
        <span className="sr-only">{t("whatsapp")}</span>
      </ExternalLink>
    </span>
  );
}

// ui/Button's pill, squared into one cell of the footer bar. Each button sits
// in its own cell div: the bar's divider (`[&>*+*]:border-s border-border`)
// colours every side of a button's transparent border, so on a bare button it
// drew a full box around «הערה פנימית» (design pass 10/12).
const FOOT_BUTTON = "flex-1 !rounded-none !px-1 text-center font-semibold aria-expanded:bg-background-alt";

/**
 * One cell of the footer bar: what it opens is under the bar.
 * @param {{ open: boolean, panelId: string, onToggle: () => void, testId: string, children: import("react").ReactNode }} props
 */
function FootCell({ open, panelId, onToggle, testId, children }) {
  return (
    <div className="flex flex-1">
      <Button variant="text" size="sm" className={FOOT_BUTTON} aria-expanded={open} aria-controls={panelId} onClick={onToggle} data-testid={testId}>
        {children}
        <CaretDown size={14} className={open ? "rotate-180" : ""} aria-hidden="true" />
      </Button>
    </div>
  );
}

/**
 * «עוד»: the other ways an order can go, the internal note, the weekly
 * repeat and the history; cancelling last.
 * @param {{ order: any, onChanged: (order: any) => void, onNote: () => void, noteId: string, noteOpen: boolean }} props
 */
function MorePanel({ order, onChanged, onNote, noteId, noteOpen }) {
  const tNote = useTranslations("dashboard.producer.orders.owner_note");
  const tHistory = useTranslations("dashboard.producer.orders.history");
  const historyId = useId();
  const [history, setHistory] = useState(false);
  return (
    <div className="flex flex-col items-start [&>*]:max-w-full">
      <OrderActions part="rest" order={order} onChanged={onChanged} />
      {!order.owner_note && (
        <Button variant="text" size="sm" aria-expanded={noteOpen} aria-controls={noteId} onClick={onNote} data-testid="owner-note-add">{tNote("order_title")}</Button>
      )}
      <Button variant="text" size="sm" aria-expanded={history} aria-controls={historyId} trailingIcon={<OpenCaret open={history} />} onClick={() => setHistory(!history)} data-testid="order-history">
        {tHistory("title")}
      </Button>
      <div className="w-full px-3"><OrderHistory key={historyKey(order)} orderId={order.id} parcel={isParcel(order)} open={history} panelId={historyId} /></div>
      <OrderRepeatControl order={order} onChanged={onChanged} />
      <OrderActions part="cancel" order={order} onChanged={onChanged} />
    </div>
  );
}

/**
 * MEH-4518, regrouped 26/12 (Sapir: too many buttons at once): everything but
 * the next step, under three words; one panel open at a time.
 * @param {{ order: any, onChanged: (order: any) => void, payLink?: string | null }} props
 */
function CardFooter({ order, onChanged, payLink }) {
  const t = useTranslations("dashboard.producer.orders.card");
  const base = useId();
  const [panel, setPanel] = useState(/** @type {"pay" | "messages" | "more" | null} */ (null));
  const [noteOpen, setNoteOpen] = useState(false);
  // The note opens above the bar, away from the tap: the cursor goes to it,
  // and back to the bar when it closes (its own button may be gone by then).
  const noteBox = useRef(/** @type {HTMLDivElement | null} */ (null));
  const bar = useRef(/** @type {HTMLDivElement | null} */ (null));
  const toggleNote = (/** @type {boolean} */ next) => {
    flushSync(() => setNoteOpen(next));
    if (next) noteBox.current?.querySelector("textarea")?.focus();
    else bar.current?.lastElementChild?.querySelector("button")?.focus();
  };
  const ids = { pay: `${base}-pay`, messages: `${base}-messages`, more: `${base}-more`, note: `${base}-note` };
  const cell = (/** @type {"pay" | "messages" | "more"} */ key) => ({
    open: panel === key,
    panelId: ids[key],
    onToggle: () => setPanel(panel === key ? null : key),
  });
  return (
    <>
      {/* MEH-4038: a saved note stays in view, with its own «עריכה». */}
      <div ref={noteBox} id={ids.note} className="empty:hidden">
        <OwnerNoteField
          kind="order"
          note={order.owner_note ?? null}
          open={noteOpen}
          onOpenChange={toggleNote}
          onSave={async (text, opened) => {
            const updated = await saveOrderNote(order.id, text, opened);
            onChanged(updated);
            return updated.owner_note ?? null;
          }}
        />
      </div>
      {/* !: the card's space-y sets this margin to 0 otherwise, and a gap shows under the bar. */}
      <div className="-mx-4 !-mb-4 border-t border-border">
        <div className="flex flex-wrap [&>*+*]:border-s [&>*+*]:border-border" ref={bar} data-testid="order-card-footer">
          {hasPayment(order) && <FootCell {...cell("pay")} testId="order-pay-toggle">{t("foot_pay")}</FootCell>}
          {order.customer_phone && <FootCell {...cell("messages")} testId="order-quick-replies-toggle">{t("foot_messages")}</FootCell>}
          <FootCell {...cell("more")} testId="order-more-toggle">{t("foot_more")}</FootCell>
        </div>
        <div id={ids.pay} hidden={panel !== "pay"} className="px-4 py-3">
          <OrderPaidControl order={order} onChanged={onChanged} payLink={payLink} />
        </div>
        <div className={panel === "messages" ? "px-4 pb-3" : ""}>
          <OrderQuickReplies order={order} open={panel === "messages"} panelId={ids.messages} />
          {panel === "messages" && <p dir="ltr" className="text-end text-sm text-fg-muted">{localPhone(order.customer_phone)}</p>}
        </div>
        <div id={ids.more} hidden={panel !== "more"} className="px-1 py-2">
          <MorePanel order={order} onChanged={onChanged} noteId={ids.note} noteOpen={noteOpen} onNote={() => toggleNote(!noteOpen)} />
        </div>
      </div>
    </>
  );
}

/**
 * `inWaiting`: the card is the open one of «מחכות לטיפול» (OrdersWaiting.jsx).
 * The section's title says the status, so «חדשה» is not repeated on it, and
 * it can take the focus from the row she tapped to open it.
 * `listStatus`: the status the open tab names («מאושרות»), not said again on a
 * card that has it; a card that differs («מוכנה לאיסוף») still says its own.
 * @param {{ order: any, onChanged: (order: any) => void, payLink?: string | null, inWaiting?: boolean, listStatus?: string | null }} props
 */
export default function OrderCard({ order, onChanged, payLink = null, inWaiting = false, listStatus = null }) {
  const t = useTranslations("dashboard.producer.orders.card");
  const locale = useLocale();
  // MEH-4882: a practice order has no payment, no customer to call and no
  // history of its own; what is left is the order and its next step.
  const practice = useInPractice();
  const cardRef = useRef(null);
  useOrderSeen(cardRef, order, !practice); // MEH-4858: «בית העסק ראה את הבקשה» on her page
  return (
    <Card as="li" ref={cardRef}
      className="space-y-3 overflow-hidden focus-ring"
      data-testid="order-card"
      data-status={order.status}
      {...(inWaiting ? { tabIndex: -1, "data-open": "" } : {})}
    >
      <OrderHead order={order} hideStatus={inWaiting || order.status === listStatus} onChanged={onChanged} />
      {!practice && <OrderChangeRequest order={order} onChanged={onChanged} />}
      <OrderLines order={order} onChanged={onChanged} />
      <OrderFacts order={order} />
      {!practice && <OrderTracking order={order} onChanged={onChanged} />}
      {order.status === "change_proposed" && (
        <Proposed order={order} />
      )}
      {order.status === "pending" && order.expires_at && (
        <p className="text-sm text-warning-800">
          {t(order.is_custom ? "custom_expires" : "expires", { when: `${dayLabel(order.expires_at, locale)}, ${hhmm(order.expires_at)}` })}
        </p>
      )}
      {/* The one next step and the way to reach the customer, in one row. An
          order with nothing to do and no phone has no row. */}
      <OrderActions part="next" order={order} onChanged={onChanged} inWaiting={inWaiting}>
        {order.customer_phone && !practice ? <ContactIcons order={order} /> : null}
      </OrderActions>
      {!practice && <OrderPunchGift order={order} onChanged={onChanged} />}
      {!practice && <CardFooter order={order} onChanged={onChanged} payLink={payLink} />}
    </Card>
  );
}
