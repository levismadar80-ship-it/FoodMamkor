// @ts-check
"use client";

/**
 * Module:   RefundNote
 * Purpose:  Something was cancelled and the buyer may already have paid for it:
 *           whom to ask about the money. One sentence for an order, a surprise
 *           bag and a group buy (backend twin: services/prepay_copy.py
 *           buyer_refund_line).
 * Does NOT: decide who sees it (the caller does), or promise a refund: the
 *           money went straight to the business and the site never held it.
 */

import { useTranslations } from "next-intl";

/** @param {{ name?: string | null, className?: string, testId?: string }} props */
export default function RefundNote({ name, className = "", testId = "refund-note" }) {
  const t = useTranslations("prepay");
  if (!name) return null;
  return <span className={`block ${className}`} data-testid={testId}>{t("refund_note", { name })}</span>;
}
