// @ts-check
/**
 * Module:   terms/business page
 * Purpose:  The terms for businesses (MEH-4815): licensing, indemnity, the
 *           business's duty over its customers' details, prices and payment.
 *           They are part of /terms, the way Etsy's Seller Policy is part of
 *           its Terms of Use; a business accepts both when it joins.
 * Does NOT: repeat the general terms (service, law, changes, IP): /terms holds
 *           them, and the intro points there.
 * Related:  app/[locale]/terms/page.js (section «business» links here),
 *           lib/legal-paths.js, backend/app/constants.py TERMS_VERSION.
 */
import { getTranslations, setRequestLocale } from "next-intl/server";
import { EnvelopeSimple } from "@phosphor-icons/react/ssr";
import { Link } from "@/i18n/navigation";
import { CONTACT_EMAIL } from "@/lib/env.client";
import LegalPage from "@/components/legal/LegalPage";
import MailLink from "@/components/legal/TermsMailLink";
import TermsOperatorBlock from "@/components/legal/TermsOperatorBlock";
import { buildLegalPageMetadata } from "@/lib/legal-page-metadata";
import { BUSINESS_TERMS_PATH } from "@/lib/legal-paths";
import { PRICING_PATH } from "@/lib/pricing";
import { pricingCopyValuesToday } from "@/lib/pricing-today";
import { pageUpdated } from "@/lib/page-dates";
import SHARED from "@/lib/server-constants.json";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildLegalPageMetadata(locale, { namespace: "terms_business", path: BUSINESS_TERMS_PATH });
}

// The operator block reuses /terms' strings (the indemnity names «מפעילת האתר»).
const SECTION_IDS = ["operator", "licensing", "indemnity", "customers", "pricing", "contact"];

// §4. «extra» and «receipts» are in force from the written notice that charging starts,
// «unmarked» from the day an unmarked order counts (backend/app/pricing.py, MEH-3180).
const PRICING_KEYS = [
  "launch", "nochoice", "threshold", "several_pages", "small", "scope",
  ...(SHARED.billing_notices_open ? ["extra"] : []),
  "dispute", "refunded",
  ...(SHARED.unmarked_orders_count ? ["unmarked"] : []),
  "early", "trial", "cancel", "unpaid", "change",
  ...(SHARED.billing_notices_open ? ["receipts"] : []),
];

/** Bold markup used by the moved legal strings. */
const b = (chunks) => <strong>{chunks}</strong>;

function renderBusinessSection(id, t, tTerms, pricingValues) {
  switch (id) {
    case "operator":
      return <TermsOperatorBlock t={tTerms} />;
    case "licensing":
      return (
        <>
          <p className="mb-3">{t.rich("sections.licensing.intro", { b })}</p>
          <p className="mb-3">{t.rich("sections.licensing.outro", { b })}</p>
          <p>{t("sections.licensing.workshops")}</p>
        </>
      );
    case "indemnity":
      return (
        <>
          <p className="mb-3">{t("sections.indemnity.body")}</p>
          <p>{t("sections.indemnity.no_supervision")}</p>
        </>
      );
    case "customers":
      return t("sections.customers.body");
    case "pricing":
      // MEH-3197: the same promises the price list makes, with the numbers
      // read from lib/pricing.js (never typed into the copy).
      return (
        <>
          <p className="mb-3">
            {t.rich("sections.pricing.free", {
              pricinglink: (chunks) => (
                <Link href={PRICING_PATH} className="text-primary underline">
                  {chunks}
                </Link>
              ),
            })}
          </p>
          {PRICING_KEYS.map((key) => (
            <p key={key} className="mb-3">
              {t(`sections.pricing.${key}`, pricingValues)}
            </p>
          ))}
          <p>{t("sections.pricing.vat")}</p>
        </>
      );
    case "contact":
      return (
        <>
          {t("sections.contact.intro")}
          <br />
          <EnvelopeSimple size={16} className="inline align-[-2px] text-primary" aria-hidden="true" /> <MailLink email={CONTACT_EMAIL} />
        </>
      );
    default:
      return null;
  }
}

export default async function BusinessTermsPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "terms_business" });
  const tTerms = await getTranslations({ locale, namespace: "terms" });
  const common = await getTranslations({ locale, namespace: "common" });
  const pricingValues = await pricingCopyValuesToday();
  return (
    <LegalPage
      contentsLabel={common("contents")}
      testId="business-terms-page"
      heading={t("heading")}
      dateLines={[tTerms("date_label", { date: pageUpdated("terms_business", locale) })]}
      intro={t.rich("intro", {
        terms: (chunks) => (
          <Link href="/terms" className="text-primary underline">
            {chunks}
          </Link>
        ),
      })}
      sections={SECTION_IDS.map((x) => ({
        id: x,
        title: x === "operator" ? tTerms("sections.operator.title") : t(`sections.${x}.title`),
        body: renderBusinessSection(x, t, tTerms, pricingValues),
      }))}
    />
  );
}
