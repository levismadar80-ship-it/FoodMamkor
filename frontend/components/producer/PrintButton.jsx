// @ts-check
"use client";

/**
 * Module:   PrintButton
 * Purpose:  The «הדפסה» button above a page that is made to be printed: one
 *           look and one word on the QR card, the till card and the day sheet.
 * Does NOT: style the paper — each page keeps its own @media print rules; the
 *           button itself never prints.
 * Related:  producer/dashboard/qr-card, rescue/counter-card, orders/day.
 */

import ActionButton from "@/components/ui/ActionButton";
import { useTranslations } from "next-intl";

/** @param {{ disabled?: boolean, className?: string, "data-testid"?: string }} props */
export default function PrintButton({ disabled = false, className = "", "data-testid": testId }) {
  const t = useTranslations("dashboard.producer.orders.day");
  return (
    <ActionButton action="print" className={`print:hidden ${className}`} disabled={disabled} onClick={() => window.print()} data-testid={testId}>
      {t("print")}
    </ActionButton>
  );
}
