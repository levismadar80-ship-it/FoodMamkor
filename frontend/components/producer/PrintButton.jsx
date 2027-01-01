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

import { useTranslations } from "next-intl";
import { Printer } from "@phosphor-icons/react";
import Button from "@/components/ui/Button";

/** @param {{ disabled?: boolean, className?: string, "data-testid"?: string }} props */
export default function PrintButton({ disabled = false, className = "", "data-testid": testId }) {
  const t = useTranslations("dashboard.producer.orders.day");
  return (
    <Button variant="outlined" size="sm" className={`print:hidden ${className}`} disabled={disabled} onClick={() => window.print()} data-testid={testId}>
      <Printer size={18} aria-hidden="true" />
      {t("print")}
    </Button>
  );
}
