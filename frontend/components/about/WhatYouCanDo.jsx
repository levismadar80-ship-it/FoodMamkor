// @ts-check
"use client";
/**
 * Module:   WhatYouCanDo
 * Purpose:  The /about block «מה אפשר לעשות כאן»: what a customer can do on
 *           the site beyond searching (alerts, orders, restock, waitlist,
 *           payment, home-screen app). The footer's «מה אפשר לעשות באתר» links here.
 * Touches:  nothing — static copy from about.consumer.can_do.
 * Does NOT: decide whether a tool is on for a business; each line says «אצל
 *           בתי עסק ש…» where the tool is the business's choice.
 * Related:  app/[locale]/about/AboutClient.jsx (renders it after «כך אנחנו בוחרות»),
 *           components/Footer.jsx (the link), lib/business-features.js (the
 *           owner-side list of the same tools).
 * History:  MEH-4506 (creation, 09/12/2026 audit of untold features).
 */
import { useTranslations } from "next-intl";
import { Check } from "@phosphor-icons/react";
import FadeInSection, { REVEAL_PRESET } from "@/components/FadeInSection";
import SectionHeading from "@/components/ui/SectionHeading";
import { WHAT_YOU_CAN_DO_ID } from "@/lib/about-anchors";

/** The anchor the footer link points at. */
export { WHAT_YOU_CAN_DO_ID };

/** One key per line under about.consumer.can_do.items, in reading order. */
export const WHAT_YOU_CAN_DO_ITEMS = ["alerts", "share_list", "route", "orders", "restock", "waitlist", "payment", "app"];

export default function WhatYouCanDo() {
  const t = useTranslations("about.consumer.can_do");
  return (
    <FadeInSection
      as="section"
      {...REVEAL_PRESET}
      id={WHAT_YOU_CAN_DO_ID}
      data-testid="about-what-you-can-do"
      className="bg-background py-9 md:py-14 scroll-mt-24"
    >
      <div className="max-w-3xl mx-auto px-4 md:px-12">
        <SectionHeading size="content" className="leading-tight mb-4">{t("heading")}</SectionHeading>
        <ul className="space-y-3 font-body-md text-base md:text-lg text-text/90 leading-relaxed">
          {WHAT_YOU_CAN_DO_ITEMS.map((key) => (
            <li key={key} className="flex gap-2.5">
              <Check size={18} weight="bold" aria-hidden="true" className="mt-1 md:mt-1.5 shrink-0 text-primary" />
              <span>{t(`items.${key}`)}</span>
            </li>
          ))}
        </ul>
      </div>
    </FadeInSection>
  );
}
