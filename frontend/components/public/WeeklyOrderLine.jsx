// @ts-check
/**
 * Module:   WeeklyOrderLine
 * Purpose:  One line above the products of a business that takes site orders:
 *           an order can come back every week. Until this line a buyer met the
 *           weekly order only inside the order form, and only when signed in.
 * States:   the menu is still loading → the line keeps its place, unseen, so
 *           the products do not move when it lands; something can be ordered
 *           weekly → the line; nothing can → nothing.
 * Does NOT: start a repeat (OrderSheetRepeat does, in the order form).
 * Related:  lib/order-repeat.js (canRepeatWeekly),
 *           app/[locale]/producer/[id]/components/ProducerSections.jsx
 * History:  MEH-4467 (creation; copy approved by Sapir 24/12/2026)
 */

import { useTranslations } from "next-intl";

import { canRepeatWeekly } from "@/lib/order-repeat";
import { useManualOrder } from "@/lib/preview-mode";

/** @param {{ menu: import("@/lib/order-cart").OrderMenu | null, pending: boolean }} props */
export default function WeeklyOrderLine({ menu, pending }) {
  const t = useTranslations("order_repeat");
  // «הוספת הזמנה»: the owner types a customer's order, nothing to offer there.
  const manual = useManualOrder();
  if (manual) return null;
  if (!pending && !canRepeatWeekly(menu)) return null;
  return (
    <p
      className={`text-sm text-fg-muted mb-3 ${pending ? "invisible" : ""}`}
      aria-hidden={pending || undefined}
      data-testid="weekly-order-line"
    >
      {t("shop_line")}
    </p>
  );
}
