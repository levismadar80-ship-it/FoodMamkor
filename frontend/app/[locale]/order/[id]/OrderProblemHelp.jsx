// @ts-check
"use client";

/**
 * Module:   OrderProblemHelp
 * Purpose:  MEH-4118 — «יש בעיה בהזמנה?» on the buyer's order page, closed by
 *           default. Open, it sends her to the business first (its own
 *           contact button, with a WhatsApp prefill that names her and the
 *           order's day), then to Mehamakor's contact form if that did not
 *           solve it. Etsy's and Airbnb's order help work the same way: the
 *           seller first, the platform second.
 * Touches:  GET /producers/{id}, shared with OrderBusinessLinks (one request).
 * Does NOT: open a case or store anything; the contact form does that
 *           (topic «order»). It also does not decide the channel
 *           (lib/contact-method.js does).
 * Related:  ./OrderBusinessLinks.jsx, components/PrimaryContactButton.jsx,
 *           lib/contact-topics.js.
 * History:  MEH-4118 (creation, buyer journey research 01/12).
 */

import { useId, useState } from "react";
import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import PrimaryContactButton from "@/components/PrimaryContactButton";
import ShowMore from "@/components/ui/ShowMore";
import { isolate } from "@/lib/bidi";

import { useOrderBusiness } from "./OrderBusinessLinks";

/**
 * @param {{ producerId: string, customerName?: string | null, day?: string | null }} props
 */
export default function OrderProblemHelp({ producerId, customerName = null, day = null }) {
  const t = useTranslations("order_status.problem");
  // «כתבו לנו» is one string site-wide (messages-hygiene): the error page's.
  const tContact = useTranslations("errors.boundary");
  const { data: producer } = useOrderBusiness(producerId);
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const waMessage = day
    ? t("wa_text", { name: customerName || "", day })
    : t("wa_text_no_day", { name: customerName || "" });
  return (
    <div data-testid="order-problem">
      <ShowMore
        size="inline"
        label={t("toggle")}
        expanded={open}
        onClick={() => setOpen(!open)}
        aria-controls={panelId}
        data-testid="order-problem-toggle"
      />
      {open && (
        <div id={panelId} className="mt-2 space-y-3 rounded-lg border border-border bg-surface p-4" data-testid="order-problem-panel">
          {producer && (
            <>
              <p className="text-text">{t("business_first", { business_name: isolate(producer.name) })}</p>
              {/* Not a new lead: she is already their customer (no contact-click count). */}
              <PrimaryContactButton producer={producer} waMessage={waMessage} track={false} quiet />
            </>
          )}
          <p className="text-fg-muted">
            {t(producer ? "then_us" : "us_only")}{" "}
            <Link href="/contact?topic=order" className="font-semibold text-primary underline focus-ring" data-testid="order-problem-contact">
              {tContact("contact_link")}
            </Link>
          </p>
        </div>
      )}
    </div>
  );
}
