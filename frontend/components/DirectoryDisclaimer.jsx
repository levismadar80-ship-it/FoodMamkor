// @ts-check
/**
 * Directory-only disclaimer — required by Israeli consumer protection law.
 *
 * Shown on every producer detail page (home-product listing surfaces
 * deferred per MEH-543) so users understand the site is a directory only —
 * the seller bears legal responsibility for products and licensing.
 *
 * MEH-1548: layered disclosure. The surface carries ONE plain-language
 * sentence; the full legal weight stays on /terms behind the link below.
 * The previous wording led with "מדריך" — the legal positioning (an
 * editorial guide, not a marketplace) but not everyday Hebrew, and QA
 * (26/07) stopped at it: "מה זאת אומרת מדריך??". The substance is
 * unchanged: every clause is derived from existing /terms wording (§1
 * מהות השירות, §3 אחריות; רישוי is in /terms/business §1), so no new legal claim is made and
 * the declared verification scope is not widened. Copy locked by Sapir
 * (variant A) — do not reword without re-approval; it is legal copy.
 * Three keys collapsed to two (body + terms_link) because variant A
 * carries the price clause inline, retiring prices_set_by_businesses.
 */
"use client";

import { useTranslations, useLocale } from "next-intl";
import { Link } from "@/i18n/navigation";
import { brandNameFor } from "@/lib/constants";

export default function DirectoryDisclaimer({ className = "" }) {
  const t = useTranslations("directory.disclaimer");
  // MEH-4380: only the brand word follows the locale («Mehamakor» on /en);
  // the locked legal sentence itself is untouched.
  const locale = useLocale();
  return (
    // MEH-2592: plain small grey text at the page end, no box — fine print
    // reads as fine print. The words are untouched (legal copy, see above).
    <div
      className={`max-w-read text-xs text-fg-muted leading-relaxed ${className}`}
      role="note"
    >
      <span className="font-semibold">{brandNameFor(locale)}</span> {t("body")}{" "}
      <Link href="/terms" className="tap-area underline hover:text-text inline-block max-w-full">
        {t("terms_link")}
      </Link>
    </div>
  );
}
