// @ts-check
"use client";

/**
 * Module:   OrderProblemHelp
 * Purpose:  Who a buyer writes to about something she already ordered: the
 *           business first, by the channel it chose and with a message that
 *           names the order; us only when it did not answer; us at once for a
 *           suspected fraud or a food safety problem. One part for an order, a
 *           surprise bag and a group buy. An event or a workshop
 *           has it already: its emails and its page name the host to ask.
 * Touches:  GET /producers/{id} (lib/use-order-business.js), unless the page
 *           already holds the business and passes it.
 * Does NOT: send or store anything. «כתבו לנו» is the contact form, which
 *           keeps the business with the message; the report is
 *           BusinessReportDialog. Nor is it a way to order: a website or an
 *           order form is skipped (talkMethod), and a click is not a lead.
 *           A business on vacation also says when it is back (OrderSheetVacation).
 * States:   a business that can be written to · one with a phone only · one
 *           with no channel, or that cannot be read (hidden, left): only us.
 * Related:  components/PrimaryContactButton.jsx (`aboutOrder`),
 *           lib/contact-method.js (talkMethod), components/ContactUsLink.jsx, lib/contact-topics.js.
 * History:  MEH-4118 (creation, on the order page, closed by default); open,
 *           the business's button first, and on every kind of order (Sapir
 *           2/1/2027: «שישר ייכתבו לבית העסק במקום שזה יעבור ביננו»).
 */

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";

import ContactUsLink from "@/components/ContactUsLink";
import PrimaryContactButton from "@/components/PrimaryContactButton";
import OrderSheetVacation from "@/components/public/OrderSheetVacation";
import Pressable from "@/components/ui/Pressable";
import { trackEvent } from "@/lib/analytics";
import { talkMethod } from "@/lib/contact-method";
import { optionalChunk } from "@/lib/optional-chunk";
import { ORDER_HELP_PARAM } from "@/lib/order-help-link";
import { useOrderBusiness } from "@/lib/use-order-business";

const BusinessReportDialog = dynamic(optionalChunk(() => import("@/components/BusinessReportDialog"), "BusinessReportDialog"), { ssr: false });

/**
 * @param {{
 *   producerId?: string | null,
 *   producer?: any,
 *   message: string,
 *   kind: "order" | "bag" | "group_buy",
 *   className?: string,
 * }} props
 * `producer`: the page already read the business, so it is not read again.
 * `message`: what opens in WhatsApp or in a mail, naming the order.
 */
export default function OrderProblemHelp({ producerId = null, producer: known = null, message, kind, className = "" }) {
  const t = useTranslations("order_help");
  const [reporting, setReporting] = useState(false);
  const { data } = useOrderBusiness(known ? null : producerId);
  const producer = known ?? data;
  const id = producer?.id ?? producerId;
  const method = talkMethod(producer);
  // From «בעיה בהזמנה?» in «ההזמנות שלי»: bring this part to her, once.
  const boxRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has(ORDER_HELP_PARAM)) return;
    boxRef.current?.scrollIntoView?.({ block: "center" });
    boxRef.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div ref={boxRef} tabIndex={-1} role="group" aria-label={t("title")} className={`space-y-2 focus:outline-none ${className}`.trim()} data-testid="order-problem">
      {/* On vacation: when it is back, before she waits for an answer. */}
      {method && <OrderSheetVacation producer={producer} />}
      {method && (
        <PrimaryContactButton
          producer={producer}
          aboutOrder={{ message, label: t(method === "phone" ? "call" : "write") }}
          onClick={() => trackEvent("order_help_clicked", { to: "business", kind })}
        />
      )}
      <div className="space-y-1 text-sm text-fg-muted">
        <p>
          {t.rich(method ? "no_answer" : "us_only", {
            link: (words) => (
              <ContactUsLink topic="order" businessId={id} className="tap-area font-semibold" onClick={() => trackEvent("order_help_clicked", { to: "us", kind })} data-testid="order-problem-contact">{words}</ContactUsLink>
            ),
          })}
        </p>
        {/* A business that cannot be read cannot be reported either (404): the line above is the way. */}
        {producer && (
          <p>
            {t.rich("urgent", {
              link: (words) => (
                <Pressable type="button" tapArea className="font-semibold text-primary text-link focus-ring rounded-sm" onClick={() => { trackEvent("order_help_clicked", { to: "report", kind }); setReporting(true); }} data-testid="order-problem-report">{words}</Pressable>
              ),
            })}
          </p>
        )}
      </div>
      {reporting && <BusinessReportDialog producerId={id} onClose={() => setReporting(false)} />}
    </div>
  );
}
