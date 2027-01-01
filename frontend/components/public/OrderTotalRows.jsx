// @ts-check
"use client";
/**
 * Module:   OrderTotalRows
 * Purpose:  The last rows of an order's sum: what a quantity deal took off,
 *           and the total under it. One look and one wording for every place
 *           where a customer reads what an order comes to before sending it.
 * Shape:    rows of a <dl>; the caller draws the <dl> and any row before them.
 * Does NOT: compute a sum (the quote does) or print what is owed on a sent
 *           order (OrderStatusClient.jsx: a sentence, not a row).
 * Related:  OrderSheetSummary.jsx (OrderTotals), cart/CartBusinessCard.jsx
 * History:  MEH-4821 (creation: the cart and the order sheet each drew it)
 */

import { useTranslations } from "next-intl";

import RollingAmount from "@/components/ui/RollingAmount";
import { shekelsText } from "@/lib/product-orders";

/** @param {{ total: number, saving?: number, estimate: boolean, totalTestId: string, savingTestId: string }} props sums in agorot */
export default function OrderTotalRows({ total, saving = 0, estimate, totalTestId, savingTestId }) {
  const t = useTranslations("producer.detail.order_sheet");
  const amount = shekelsText(total);
  return (
    <>
      {saving > 0 && (
        <div className="flex justify-between gap-3 text-sm text-fg-muted">
          <dt>{t("deal_saving_label")}</dt>
          <dd className="tabular-nums" data-testid={savingTestId}>
            {t.rich("deal_saving_amount", {
              amount: shekelsText(saving),
              num: (chunks) => <bdi dir="ltr">{chunks}</bdi>,
            })}
          </dd>
        </div>
      )}
      <div className="flex justify-between gap-3 font-semibold text-lg text-text">
        <dt>{t("total_label")}</dt>
        <dd className="tabular-nums" data-testid={totalTestId}>
          <RollingAmount text={t(estimate ? "amount_estimate" : "amount", { amount })} amount={amount} />
        </dd>
      </div>
    </>
  );
}
