// @ts-check
"use client";

/**
 * Module:   HomeSurpriseEntry
 * Purpose:  «הפתיעו אותי» after the list of businesses: for someone who went
 *           through it and still does not know what she wants (ADR-046 #4a).
 * Does NOT: load a card or a photo. The swipe is a page of its own, /surprise.
 * History:  02/01/2027. The button of 17/07–22/12/2026 opened one random
 *           business; this one opens a round of cards.
 */
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { buttonLook } from "@/components/ui/Button";

export default function HomeSurpriseEntry() {
  const t = useTranslations("surprise");
  return (
    <div className="mx-auto max-w-7xl px-4 pb-8 text-center" data-testid="home-surprise">
      <p className="mb-3 text-base text-text">{t("home_line")}</p>
      <Link href="/surprise" className={buttonLook("secondary", "lg")}>{t("title")}</Link>
    </div>
  );
}
