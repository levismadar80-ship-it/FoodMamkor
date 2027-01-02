// @ts-check
/**
 * Module:   NotAPartyLine
 * Purpose:  One line under a buy / reserve / sign-up button that names who the
 *           customer is dealing with, and says Mehamakor is not the seller.
 *           Where something is sold (`loadSeller`), «פרטי המוכר» follows the
 *           sentence and opens the seller's legal details (SellerDetails.jsx).
 * Does NOT: hold the full clause — that lives in the terms (the «service»
 *           section of the terms page).
 * History:  MEH-3570 (creation, 21/11/2026) — the food-law check in MEH-3026
 *           rests on Mehamakor never being a party; this puts it where the
 *           customer commits, not only in the terms · MEH-4467 (seller details).
 */
"use client";

import { useTranslations } from "next-intl";
import SellerDetails from "@/components/public/SellerDetails";

/** @param {{ name?: string | null, loadSeller?: Parameters<typeof SellerDetails>[0]["load"], testId?: string, centred?: boolean, className?: string }} props */
export default function NotAPartyLine({ name, loadSeller = null, testId = "not-a-party-line", centred = true, className = "" }) {
  const t = useTranslations("directory.not_a_party");
  const trimmed = (name || "").trim();
  const sentence = trimmed ? t("named", { name: trimmed }) : t("unnamed");
  const look = `text-xs text-fg-muted ${centred ? "text-center " : ""}${className}`;
  if (loadSeller) return <SellerDetails intro={sentence} load={loadSeller} className={look} testId={testId} />;
  return <p className={look} data-testid={testId}>{sentence}</p>;
}
