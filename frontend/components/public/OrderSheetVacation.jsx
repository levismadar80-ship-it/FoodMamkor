// @ts-check
"use client";
/**
 * Module:   OrderSheetVacation
 * Purpose:  In the order sheet of a business on vacation, one line that says so
 *           and when it returns, in the business page's own words, since the
 *           days offered start only after the return.
 * Does NOT: decide which days are offered (the server does).
 * Related:  components/public/OrderSheet.jsx,
 *           app/[locale]/producer/[id]/components/ProducerHeader.jsx
 * History:  MEH-4467 (creation).
 */

import { useLocale, useTranslations } from "next-intl";
import { isOnVacation } from "@/lib/availability";
import { getVacationReturnDate } from "@/app/[locale]/producer/[id]/lib/producer-format";

/** @param {{ producer: any }} props */
export default function OrderSheetVacation({ producer }) {
  const t = useTranslations("producer.detail.header.status");
  const locale = useLocale();
  if (!producer || !isOnVacation(producer)) return null;
  const date = getVacationReturnDate(producer, locale);
  return (
    <p className="mb-3 text-sm text-fg-muted" data-testid="order-sheet-vacation">
      {date ? t("vacation", { date }) : t("vacation_no_date")}
    </p>
  );
}
