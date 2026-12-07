// @ts-check
"use client";
/**
 * Module:   CustomRequestRow
 * Purpose:  «משהו שלא ברשימה?» after the business page's products: the way
 *           into a custom request (an event cake, a tray for 40), shown only
 *           when the business takes them (custom_request_lead_days set).
 * Does NOT: decide whether the business takes custom requests (the server
 *           sends custom_request_lead_days, product_order_custom.py) or hold
 *           the form (CustomRequestSheet.jsx, loaded when opened).
 * Related:  app/[locale]/producer/[id]/components/ProducerSections.jsx (where
 *           it sits: Sapir picked «שורה אחרי המוצרים», 07/12/2026).
 * History:  MEH-4389 step 2ד (creation; Etsy «Request a custom order» pattern).
 */

import dynamic from "next/dynamic";
import { useState } from "react";
import { useTranslations } from "next-intl";

import Button from "@/components/ui/Button";
import { fulfilmentsOffered } from "@/lib/order-sheet";

// guard-ok: as the order sheet (optional-chunk-guard REQUIRED), a buyer who tapped must see a failed load, not nothing.
const CustomRequestSheet = dynamic(() => import("@/components/public/CustomRequestSheet"), { ssr: false });

/**
 * @param {{ producer: any, menu?: any, hidden?: boolean }} props
 *   menu: the order menu when it was read, for the ways offered (pickup /
 *   delivery); hidden: the business's own page (it does not order from itself).
 */
export default function CustomRequestRow({ producer, menu = null, hidden = false }) {
  const t = useTranslations("producer.detail.custom_request");
  const [open, setOpen] = useState(false);
  const leadDays = producer?.custom_request_lead_days;
  if (hidden || leadDays === null || leadDays === undefined) return null;
  const offered = menu ? fulfilmentsOffered(menu, false) : [];
  const ways = offered.length ? offered : ["pickup"];
  return (
    <div className="mt-6 rounded-xl border border-border bg-surface p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between" data-testid="custom-request-row">
      <div>
        <p className="font-semibold text-text">{t("row_title")}</p>
        <p className="text-sm text-fg-muted">{t("row_body")}</p>
      </div>
      <Button type="button" variant="outlined" onClick={() => setOpen(true)} data-testid="custom-request-open" className="shrink-0">
        {t("row_cta")}
      </Button>
      {open && <CustomRequestSheet producer={producer} leadDays={leadDays} ways={ways} onClose={() => setOpen(false)} />}
    </div>
  );
}
