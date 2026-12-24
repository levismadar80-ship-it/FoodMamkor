// @ts-check
"use client";
/**
 * Module:   SellerDetails
 * Purpose:  «מהמקור לא המוכרת ולא צד לעסקה» in view, and «פרטי המוכר» that
 *           opens the seller's name, business number and city, with one line
 *           on why the law asks for them (Consumer Protection Law §14ג).
 *           The number is not in the visible text until she opens it.
 * Does NOT: fetch anything — the order menu or the buyer's order page passes
 *           the name and number. Never on the public business page.
 * Related:  components/public/OrderSheet.jsx (before the order) ·
 *           app/[locale]/order/[id]/OrderStatusClient.jsx (after it) ·
 *           components/ui/ShowMore.jsx (the toggle).
 * History:  MEH-4008 (creation; was the always-open `seller_line`, MEH-3216).
 */

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import ShowMore from "@/components/ui/ShowMore";
import SourceLink from "@/components/ui/SourceLink";
import { REMOTE_SALE_LAW_URL } from "@/lib/outside-sources";
import { useCityLabel } from "@/lib/place-names-context";

/**
 * @param {{ name: string, number?: string | null, city?: string | null, testId?: string }} props
 *   number: empty → «עוד לא הוזן» (the owner's preview only; a buyer's menu always has one).
 */
export default function SellerDetails({ name, number, city, testId = "order-sheet-seller" }) {
  const t = useTranslations("producer.detail.order_sheet");
  const cityLabel = useCityLabel();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const where = cityLabel(city?.trim()) || "none";
  return (
    <div data-testid={testId}>
      <p>
        {t("seller_not_a_party")}{" "}
        <ShowMore
          size="inline"
          label={t("seller_details_link")}
          expanded={open}
          onClick={() => setOpen((v) => !v)}
          aria-controls={panelId}
          data-testid={`${testId}-toggle`}
        />
      </p>
      <div id={panelId} hidden={!open} className="mt-1 space-y-1" data-testid={`${testId}-details`}>
        <p>{number ? t("seller_details", { name, number, city: where }) : t("seller_details_no_number", { name, city: where })}</p>
        <p>{t("seller_law")}</p>
        <p>
          <SourceLink href={REMOTE_SALE_LAW_URL} testId={`${testId}-law-source`}>
            {t("seller_law_source")}
          </SourceLink>
        </p>
      </div>
    </div>
  );
}
