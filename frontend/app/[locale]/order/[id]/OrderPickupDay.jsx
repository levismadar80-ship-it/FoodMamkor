// @ts-check
"use client";

/**
 * Module:   OrderPickupDay
 * Purpose:  MEH-4773 — on the day of the pickup, two ready messages to the
 *           business on WhatsApp: «הגעתי» and «אאחר קצת». Square's curbside
 *           «HERE» text and Dynamics' «I am here» link are the model for the
 *           first; for running late the booking apps have no button, their
 *           guests write to the business.
 * Touches:  GET /producers/{id}, shared with OrderBusinessLinks (one request).
 * Does NOT: store or send anything: WhatsApp opens and she sends. Shown only
 *           when the business takes messages on WhatsApp, since no other
 *           channel has a prefill; otherwise its contact button is enough.
 * Related:  ./OrderBusinessLinks.jsx, ./OrderProblemHelp.jsx (the other
 *           ready message), lib/contact-method.js.
 * History:  MEH-4773 (creation, 22/12/2026).
 */

import { useTranslations } from "next-intl";
import { WhatsappLogo } from "@phosphor-icons/react";

import ActionRow from "@/components/ui/ActionRow";
import ExternalLink from "@/components/ui/ExternalLink";
import { buttonLook } from "@/components/ui/Button";
import { isolate } from "@/lib/bidi";
import { getPrimaryContactHref, isWhatsAppPrimary } from "@/lib/contact-method";
import { handoverOf, israelDay } from "@/lib/product-orders";
import { useNow } from "@/lib/use-israel-today";

import { useOrderBusiness } from "./OrderBusinessLinks";
import { ORDER_ACCEPTED_STATUSES } from "@/lib/server-lists";

const MESSAGES = /** @type {const} */ (["here", "late"]);

/**
 * A pickup the business took on, whose day is today on the Israel clock. Until
 * the day ends, not the window: she may be late. Not once she wrote that she
 * can't come: «הגעתי» would answer the opposite.
 * @param {any} order
 * @param {Date} [now]
 */
export function isPickupToday(order, now = new Date()) {
  return (
    order.fulfilment === "pickup" &&
    ORDER_ACCEPTED_STATUSES.includes(order.status) &&
    !order.cant_come &&
    Boolean(order.slot_start) &&
    israelDay(handoverOf(order).start) === israelDay(now.toISOString())
  );
}

/** @param {{ order: any }} props */
export default function OrderPickupDay({ order }) {
  const t = useTranslations("order_status.pickup_day");
  const { data: producer } = useOrderBusiness(order.producer_id);
  const now = useNow();
  if (!producer || !isPickupToday(order, now) || !isWhatsAppPrimary(producer)) return null;
  const hrefOf = (/** @type {string} */ key) =>
    getPrimaryContactHref(producer, t(`${key}_text`, { name: order.customer_name || "" }));
  if (!hrefOf("here")) return null;
  return (
    <div className="space-y-2 border-t border-border pt-3" data-testid="order-pickup-day">
      <p className="text-fg-muted">{t("lead", { business_name: isolate(producer.name) })}</p>
      <ActionRow className="sm:w-full">
        {MESSAGES.map((key) => (
          <ExternalLink key={key} href={hrefOf(key)} newTab className={buttonLook("outlined", "md")} data-testid={`order-pickup-${key}`}>
            <WhatsappLogo size={18} aria-hidden="true" />
            {t(key)}
          </ExternalLink>
        ))}
      </ActionRow>
    </div>
  );
}
