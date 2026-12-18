// @ts-check
/**
 * Module:   OrderOpenLine
 * Purpose:  The line above a business's products that says ordering is open
 *           («אפשר להזמין באתר»), plus «אישור אוטומטי» with a check icon
 *           once the menu says the business confirms orders by itself, as
 *           Airbnb marks Instant Book on the listing, before the booking step.
 * Does NOT: decide auto-confirm (backend `auto_confirms`, menu `auto_confirm`);
 *           the order sheet's own note is AutoConfirmNote.
 * Related:  app/[locale]/producer/[id]/components/ProducerSections.jsx,
 *           components/public/AutoConfirmNote.jsx
 * History:  MEH-4467 (15/12/2026, Sapir approved the recommendation).
 */
import { CheckCircle } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";

/** @param {{ autoConfirm?: boolean }} props */
export default function OrderOpenLine({ autoConfirm = false }) {
  const t = useTranslations("producer.detail");
  return (
    <p className="text-sm font-medium text-primary mb-3" data-testid="order-open-line">
      {t("order_cart.open_line")}
      {autoConfirm && (
        <span className="ms-2 inline-flex items-center gap-1 whitespace-nowrap" data-testid="order-auto-confirm-mark">
          <span aria-hidden="true" className="text-fg-muted">·</span>
          <CheckCircle aria-hidden="true" weight="fill" className="h-3.5 w-3.5" />
          {t("order_sheet.auto_title")}
        </span>
      )}
    </p>
  );
}
