// @ts-check
/**
 * Module:   LogoStory
 * Purpose:  The closed row «מה הסיפור של הלוגו?» at the end of the /about FAQ:
 *           the five-seed mark (MEH-637) and what it means (MEH-3988).
 * Does NOT: join the FAQPage JSON-LD (it is not a shopper's question).
 * Related:  app/[locale]/about/page.js (hands it to components/HubFaq.jsx)
 * History:  Refs MEH-2827 — was its own section of /about; moved into a closed
 *           row when the page was shortened (Sapir 23/12/2026).
 */
import Image from "next/image";
import { getTranslations } from "next-intl/server";
import DisclosureRow from "@/components/ui/DisclosureRow";

/** @param {{ locale: string }} props */
export default async function LogoStory({ locale }) {
  const t = await getTranslations({ locale, namespace: "about.consumer.logo" });
  return (
    <DisclosureRow
      look="card"
      testId="about-logo"
      label={
        <span className="flex items-center gap-2.5">
          {/* Decorative here: the words next to it already say «the logo». */}
          <Image src="/logo.svg" alt="" width={28} height={28} unoptimized className="shrink-0" />
          {t("heading")}
        </span>
      }
    >
      <div className="space-y-3">
        <p>{t("body1")}</p>
        <p>{t("body2")}</p>
        <p>{t("closing")}</p>
      </div>
    </DisclosureRow>
  );
}
