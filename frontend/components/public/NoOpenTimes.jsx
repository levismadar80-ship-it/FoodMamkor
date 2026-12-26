// @ts-check
"use client";
/**
 * Module:   NoOpenTimes
 * Purpose:  The one line for a business that has no order time to offer, in
 *           the order window and on its card in /cart: on vacation it says so
 *           with the return date (the words of the business page's header),
 *           and in both cases how to go on.
 * Does NOT: decide that there is no time (the callers read menu.slots), or
 *           draw the contact button: each caller places PrimaryContactButton
 *           where its own main button sits.
 * Related:  components/public/OrderSheet.jsx, app/[locale]/cart/CartBusinessCard.jsx
 * History:  MEH-4467 (24/12/2026)
 */
import { useLocale, useTranslations } from "next-intl";

import { getVacationReturnDate } from "@/app/[locale]/producer/[id]/lib/producer-format";
import InlineMessage from "@/components/ui/InlineMessage";
import { isOnVacation } from "@/lib/availability";

/** @param {{ producer: any, allFull?: boolean, testId?: string }} props */
export default function NoOpenTimes({ producer, allFull = false, testId = "order-sheet-no-slots" }) {
  const t = useTranslations("producer.detail.order_sheet");
  const tStatus = useTranslations("producer.detail.header.status");
  const locale = useLocale();
  const away = Boolean(producer) && isOnVacation(producer);
  const date = away ? getVacationReturnDate(producer, locale) : null;
  // The first sentence says what is wrong, so it is the bold one, as the
  // vacation line is; the second says how to go on.
  const text = t(allFull ? "all_full" : "no_slots");
  const cut = away ? 0 : text.indexOf(". ") + 1;
  return (
    <InlineMessage tone="info">
      <span data-testid={testId}>
        {away && <span className="block font-semibold" data-testid="no-open-times-vacation">{date ? tStatus("vacation", { date }) : tStatus("vacation_no_date")}</span>}
        {cut > 0 && <span className="font-semibold">{text.slice(0, cut)}</span>}
        {text.slice(cut)}
      </span>
    </InlineMessage>
  );
}
