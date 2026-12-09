// @ts-check
"use client";

/**
 * Module:   OrderQuickReplies
 * Purpose:  «תשובות מוכנות» on the order card: a closed list of fixed WhatsApp
 *           replies (ready for pickup, something ran out, running late, thank
 *           you). Each opens WhatsApp to this customer with the text written,
 *           her first name in it; she can still edit it there before sending.
 * Touches:  nothing on the server: a wa.me link (lib/utils.js getWhatsAppHref).
 * Does NOT: send anything, or let the business save her own texts (that would
 *           need a table, MEH-4035 over_engineering_guard). Renders nothing for
 *           an order with no phone (the buyer deleted her account).
 * Related:  OrderCard.jsx (the «וואטסאפ ללקוח» link above it)
 * History:  MEH-4035 (creation; Shopify Inbox quick replies) · MEH-4233 (a
 *           delivery order's «ההזמנה מוכנה» says it is on its way, not «לאיסוף»)
 */

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { WhatsappLogo } from "@phosphor-icons/react";

import Link from "@/components/ui/Link";
import ShowMore from "@/components/ui/ShowMore";
import { getWhatsAppHref } from "@/lib/utils";
import { replyName } from "@/lib/order-reminder";

/** The replies, in the order a day meets them; each is a key in he.json. */
export const QUICK_REPLIES = /** @type {const} */ (["ready", "sold_out", "late", "thanks"]);

// MEH-4202: replyName lives in lib/order-reminder.js; re-exported for callers here.
export { replyName };

/** The text key of a reply: «ready» has its own words for a delivery (MEH-4233).
 * @param {string} key @param {string | null | undefined} fulfilment */
export function replyTextKey(key, fulfilment) {
  return key === "ready" && fulfilment === "delivery" ? "ready_delivery" : key;
}

/** @param {{ order: { customer_phone?: string | null, customer_name?: string | null, fulfilment?: string | null } }} props */
export default function OrderQuickReplies({ order }) {
  const t = useTranslations("dashboard.producer.orders.quick_replies");
  const listId = useId();
  const [open, setOpen] = useState(false);
  if (!order.customer_phone) return null;
  const name = replyName(order.customer_name);

  return (
    <div data-testid="order-quick-replies">
      <ShowMore size="inline" label={t("title")} expanded={open} onClick={() => setOpen(!open)} aria-controls={listId} />
      <ul id={listId} hidden={!open} className="pt-1 space-y-1">
        {QUICK_REPLIES.map((key) => (
          <li key={key}>
            <Link
              href={getWhatsAppHref(order.customer_phone, t(`texts.${replyTextKey(key, order.fulfilment)}`, { name }))}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 min-h-touch text-sm font-medium no-underline"
              data-testid={`order-quick-reply-${key}`}
            >
              <WhatsappLogo size={16} aria-hidden="true" />
              {t(`labels.${key}`)}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
