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
 *           its badge, guests, request text and photo, no «0 ₪»)
 */

import { useLocale, useTranslations } from "next-intl";
import { Phone, WhatsappLogo } from "@phosphor-icons/react";
import Badge from "@/components/ui/Badge";
import Link from "@/components/ui/Link";
import ImageWithFallback from "@/components/ImageWithFallback";
import { getWhatsAppHref } from "@/lib/utils";
import OrderQuickReplies from "@/components/dashboard/orders/OrderQuickReplies";
import { telHref } from "@/lib/contact-method";
import { addressLine } from "@/lib/address-line";
import { dayLabel, estimateKind, handoverOf, hhmm, localPhone, rangeEnds, shekelsText, toPayAgorot } from "@/lib/product-orders";
import { orderLineName } from "@/lib/product-variants";  // MEH-3617
import { isolate } from "@/lib/bidi";  // MEH-3978
import OrderActions from "./OrderActions";
import OrderRepeatControl from "./OrderRepeatControl";  // MEH-3933
import OrderHistory from "./OrderHistory";  // MEH-4033
import OwnerNoteField from "./OwnerNoteField";  // MEH-4038
import { saveOrderNote } from "@/lib/owner-notes";
import OrderPaidControl from "./OrderPaidControl";  // MEH-3962
import { isOwed } from "@/lib/order-paid";  // MEH-3962
import { REPEAT_FROM } from "@/lib/order-customers";  // Refs MEH-3962
import OrderMarginLine from "./OrderMarginLine";  // MEH-3962

const HTTPS = /^https:\/\//;
const THUMB_PX = 64;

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
    <div className="flex items-start gap-3 rounded-lg bg-background-alt p-3" data-testid="order-custom">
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
    </div>
  );
}

/** @param {{ order: any }} props */
function OrderLines({ order }) {
  if (order.is_custom) return <CustomRequestLines order={order} />;
  return <ItemLines order={order} />;
}

/** @param {{ order: any }} props */
function ItemLines({ order }) {
  const t = useTranslations("dashboard.producer.orders.card");
  const tStatus = useTranslations("order_status");  // MEH-4073: one «הערה: {note}» key for business and buyer
  return (
    <ul className="text-sm text-text space-y-0.5" data-testid="order-lines">
      {order.items.map((line, index) => (
        <li key={`${line.name}-${index}`}>
          {t("line", { qty: line.qty, name: isolate(orderLineName(line)) })}
          {line.note && <span className="block text-xs text-fg-muted" data-testid="order-line-note">{tStatus("line_note", { note: isolate(line.note) })}</span>}{/* MEH-4073 */}
        </li>
      ))}
    </ul>
  );
}

/** @param {{ order: any }} props */
function OrderFacts({ order }) {
  const t = useTranslations("dashboard.producer.orders.card");
  const fee = order.delivery_fee_agorot ?? 0;
  // MEH-4389: a custom request owes nothing until a price: «0 ₪» would mislead.
  // Pending: none yet. Proposed: the price sent, until the buyer accepts it.
  const unpriced = order.is_custom && order.status === "pending";
  const proposed = order.is_custom && order.status === "change_proposed" ? order.proposal?.total_agorot ?? null : null;
  return (
    <div className="text-sm text-fg-muted space-y-1">
      {/* MEH-4389: the one thing she has to do, in a warm strip of its own. */}
      {unpriced ? (
        <p className="inline-flex rounded-md bg-warning-50 px-2.5 py-1 font-semibold text-warning-800" data-testid="order-total">
          {t("custom_no_price")}
        </p>
      ) : (
        <p className="font-medium text-text" data-testid="order-total">
          {t("total", { total: shekelsText(proposed !== null ? proposed + fee : toPayAgorot(order)) })}
        </p>
      )}
      {fee > 0 && <p>{t("delivery_fee", { fee: shekelsText(fee) })}</p>}
      <OrderMarginLine margin={order.margin} />
      {order.has_estimate && !order.is_custom && (order.final_total_agorot ?? null) === null && (
        <p>{t(estimateKind(order.items) === "range" ? "estimate_range" : "estimate")}</p>
      )}
      {/* MEH-3971: the city too — she may deliver to several. */}
      {order.delivery_address && <p data-testid="order-address">{t("address", { address: isolate(addressLine(order.delivery_address, order.delivery_city)) })}</p>}
      {order.note && !order.is_custom && <p>{t("note", { note: isolate(order.note) })}</p>}
      {order.age_declared && <p>{t("age")}</p>}
    </div>
  );
}

/** @param {{ order: any }} props */
function OrderHead({ order }) {
  const t = useTranslations("dashboard.producer.orders");
  const tWindows = useTranslations("dashboard.producer.orders.windows");
  const tRepeat = useTranslations("order_repeat");
  const tPaid = useTranslations("dashboard.producer.orders.paid");
  const locale = useLocale();
  return (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0">
        <p className="font-bold text-text">{order.customer_name}</p>
        <p className="text-sm text-fg-muted" data-testid="order-slot">
          {/* MEH-4012: a day order shows its agreed hour, or «השעה בתיאום». */}
          {handoverOf(order).open
            ? t("card.slot_day", { kind: tWindows(order.fulfilment), day: dayLabel(order.slot_start, locale) })
            : t("card.slot", {
                kind: tWindows(order.fulfilment),
                day: dayLabel(order.slot_start, locale),
                ...rangeEnds(handoverOf(order).start, handoverOf(order).end),
              })}
        </p>
        {/* MEH-4205: the owner view sends place_label only when it tells orders apart (order_places.only_places) */}
        {order.place_label && (
          <p className="text-sm text-fg-muted" data-testid="order-place">
            {t(order.fulfilment === "delivery" ? "card.place_delivery" : "card.place_pickup", { place: isolate(order.place_label) })}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5">
        <span data-testid="order-status">
          <Badge>{t(`status.${order.status}`)}</Badge>
        </span>
        {/* MEH-4389: asked for outside the list, answered with a price. */}
        {order.is_custom && (
          <span data-testid="order-custom-badge">
            <Badge>{t("card.custom_badge")}</Badge>
          </span>
        )}
        {/* MEH-3962: taken on and not marked paid. */}
        {isOwed(order) && (
          <span data-testid="order-unpaid-badge">
            <Badge>{tPaid("unpaid")}</Badge>
          </span>
        )}
        {/* MEH-3933: an order of a weekly repeat. */}
        {order.repeat && (
          <span data-testid="order-repeat-badge">
            <Badge>{tRepeat(order.repeat === "active" ? "badge" : "badge_stopped")}</Badge>
          </span>
        )}
        {/* Refs MEH-3962 (Cake it): she ordered before; the count matches «הלקוחות שלכם». */}
        {order.customer_orders >= REPEAT_FROM && (
          <span data-testid="order-repeat-customer">
            <Badge>{t("customers.repeat_count", { count: order.customer_orders })}</Badge>
          </span>
        )}
        {/* MEH-4200: the business added it itself; the site sends it nothing. */}
        {order.source === "owner" && (
          <span data-testid="order-manual-badge">
            <Badge>{t("manual_badge")}</Badge>
          </span>
        )}
      </div>
    </div>
  );
}

/** @param {{ order: any, onChanged: (order: any) => void, payLink?: string | null }} props */
export default function OrderCard({ order, onChanged, payLink = null }) {
  const t = useTranslations("dashboard.producer.orders.card");
  const locale = useLocale();
  return (
    <li
      className="rounded-lg border border-border bg-surface p-4 space-y-3"
      data-testid="order-card"
      data-status={order.status}
    >
      <OrderHead order={order} />
      <OrderLines order={order} />
      <OrderFacts order={order} />
      <div className="flex flex-wrap items-center gap-x-4">
        <a
          href={(order.customer_phone && telHref(`+${order.customer_phone}`)) || undefined}
          dir="ltr"
          className="inline-flex items-center gap-1.5 min-h-touch text-sm font-medium text-primary focus-ring rounded-sm"
          aria-label={t("phone")}
        >
          <Phone size={16} aria-hidden="true" />
          {localPhone(order.customer_phone)}
        </a>
        <a
          href={getWhatsAppHref(order.customer_phone)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 min-h-touch text-sm font-medium text-primary focus-ring rounded-sm"
          data-testid="order-whatsapp"
        >
          <WhatsappLogo size={16} aria-hidden="true" />
          {t("whatsapp")}
        </a>
      </div>
      {/* MEH-4035: fixed WhatsApp replies, under the contact row they extend. */}
      <OrderQuickReplies order={order} />
      {order.status === "change_proposed" && (
        <p className="text-sm text-fg-muted">{t("proposal_sent")}</p>
      )}
      {order.status === "pending" && order.expires_at && (
        <p className="text-sm text-fg-muted">
          {t(order.is_custom ? "custom_expires" : "expires", { when: `${dayLabel(order.expires_at, locale)} ${hhmm(order.expires_at)}` })}
        </p>
      )}
      {/* MEH-4038: the business's private note; the buyer never sees it. */}
      <OwnerNoteField
        kind="order"
        note={order.owner_note ?? null}
        onSave={async (text) => {
          const updated = await saveOrderNote(order.id, text);
          onChanged(updated);
          return updated.owner_note ?? null;
        }}
      />
      <OrderRepeatControl order={order} onChanged={onChanged} />
      <OrderPaidControl order={order} onChanged={onChanged} payLink={payLink} />
      <OrderActions order={order} onChanged={onChanged} />
      <OrderHistory orderId={order.id} />
    </li>
  );
}
