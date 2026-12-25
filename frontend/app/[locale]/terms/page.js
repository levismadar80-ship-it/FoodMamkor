// @ts-check
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Envelope } from "@phosphor-icons/react/ssr";
import { Link } from "@/i18n/navigation";
import { CONTACT_EMAIL } from "@/lib/env.client";
import LegalPage from "@/components/legal/LegalPage";
import { buildLegalPageMetadata } from "@/lib/legal-page-metadata";
import { PRICING_PATH } from "@/lib/pricing";
import { pricingCopyValuesToday } from "@/lib/pricing-today";
import SHARED from "@/lib/server-constants.json";
import { pageUpdated } from "@/lib/page-dates";
import ExternalLink from "@/components/ui/ExternalLink";
import EmailAddress from "@/components/ui/EmailAddress";

// MEH-475 PR-C4b/chunk-3: terms of use i18n. SECTIONS-array shape
// matches accessibility + privacy. Operator section (MEH-630) preserved
// verbatim. Double-geresh (התשכ״ח, אביב–יפו en-dash) intact in
// translation values.
// MEH-476 PR 3b2: per-page hreflang via buildAlternates.
export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildLegalPageMetadata(locale, { namespace: "terms", path: "/terms" });
}

// MEH-653: CONTACT_EMAIL imported from lib/env.client (Vercel env var with fallback).
// Operator-block contact uses CONTACT_EMAIL (was noreply@; PII/contact fix, refs MEH-720).

const SECTION_IDS = [
  "operator",
  "service",
  "licensing",
  "age",
  "responsibility",
  "verified",
  "report",
  "ip",
  "changes",
  "law",
  "privacy",
  "pricing",
  "orders",
  "reviews",
  "ai_orders",
  "contact",
];

// Terms §11. «extra» and «receipts» are in force from the written notice that charging starts,
// «unmarked» from the day an unmarked order counts (backend/app/pricing.py, MEH-3180).
const PRICING_KEYS = [
  "launch", "nochoice", "threshold", "several_pages", "small", "scope",
  ...(SHARED.billing_notices_open ? ["extra"] : []),
  "dispute", "refunded",
  ...(SHARED.unmarked_orders_count ? ["unmarked"] : []),
  "early", "trial", "cancel", "unpaid", "change",
  ...(SHARED.billing_notices_open ? ["receipts"] : []),
];

// MEH-4437: paragraph keys of the numbered sections 12–14 (Sapir approved 08/12/2026).
const PARAGRAPHS = {
  orders: ["p1", "p2", "p3", "p4", "p5", "p6", "p7"],
  reviews: ["p1", "p2", "p3"],
  ai_orders: ["p1", "p2", "p3", "p4"],
};

function MailLink({ email }) {
  return (
    <ExternalLink
      href={`mailto:${email}`}
      className="text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current"
      dir="ltr"
    >
      <EmailAddress email={email} />
    </ExternalLink>
  );
}

function renderBody(id, t, pricingValues) {
  switch (id) {
    case "operator":
      return (
        <>
          <p className="mb-3">
            <strong>{t("sections.operator.operator_label")}</strong>{" "}
            {t("sections.operator.operator_value")}
          </p>
          <p className="mb-3">
            <strong>{t("sections.operator.trade_label")}</strong>{" "}
            {t("sections.operator.trade_value")}
          </p>
          <p>
            <strong>{t("sections.operator.contact_label")}</strong>{" "}
            <MailLink email={CONTACT_EMAIL} />
          </p>
        </>
      );
    case "service":
      return t.rich("sections.service.body", {
        b: (chunks) => <strong>{chunks}</strong>,
      });
    case "licensing":
      return (
        <>
          <p className="mb-3">
            {t.rich("sections.licensing.intro", {
              b: (chunks) => <strong>{chunks}</strong>,
            })}
          </p>
          <p>
            {t.rich("sections.licensing.outro", {
              b: (chunks) => <strong>{chunks}</strong>,
            })}
          </p>
        </>
      );
    case "age":
      return t.rich("sections.age.body", {
        b: (chunks) => <strong>{chunks}</strong>,
      });
    case "responsibility":
      return t("sections.responsibility.body");
    case "verified":
      // MEH-760: ADR-022 gate 3 — two-tier verification (§5.1–5.5).
      return (
        <>
          <p className="mb-3">{t("sections.verified.intro")}</p>
          <h3 className="font-semibold text-text mt-4 mb-2">
            {t("sections.verified.verified_badge_title")}
          </h3>
          <p className="mb-3">{t("sections.verified.verified_badge_body")}</p>
          <h3 className="font-semibold text-text mt-4 mb-2">
            {t("sections.verified.certificates_title")}
          </h3>
          <p className="mb-3">{t("sections.verified.certificates_body")}</p>
          <h3 className="font-semibold text-text mt-4 mb-2">
            {t("sections.verified.declared_title")}
          </h3>
          <p className="mb-3">{t("sections.verified.declared_body")}</p>
          <h3 className="font-semibold text-text mt-4 mb-2">
            {t("sections.verified.indemnity_title")}
          </h3>
          <p className="mb-3">{t("sections.verified.indemnity_body")}</p>
          <p>{t("sections.verified.no_supervision")}</p>
        </>
      );
    case "report":
      return (
        <>
          <p className="mb-3">{t("sections.report.intro")}</p>
          <ul className="list-disc ps-6 space-y-2">
            <li>{t("sections.report.item_button")}</li>
            <li>
              {t.rich("sections.report.item_email", {
                email: () => <MailLink email={CONTACT_EMAIL} />,
              })}
            </li>
            <li>
              {t.rich("sections.report.item_form", {
                contactlink: (chunks) => (
                  <Link href="/contact" className="text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current">
                    {chunks}
                  </Link>
                ),
              })}
            </li>
          </ul>
          <p className="mt-3">
            {t.rich("sections.report.outro", {
              b: (chunks) => <strong>{chunks}</strong>,
            })}
          </p>
        </>
      );
    case "ip":
      // MEH-4170: 7.1–7.6 (ownership, copying, scraping, upload licence,
      // uploader warranty, infringement reports).
      return (
        <>
          {["p1", "p2", "p3", "p4", "p5"].map((key) => (
            <p key={key} className="mb-3">
              {t(`sections.ip.${key}`)}
            </p>
          ))}
          <p>
            {t.rich("sections.ip.p6", {
              email: () => <MailLink email={CONTACT_EMAIL} />,
            })}
          </p>
        </>
      );
    case "changes":
      return t("sections.changes.body");
    case "law":
      return t.rich("sections.law.body", {
        b: (chunks) => <strong>{chunks}</strong>,
      });
    case "privacy":
      return t.rich("sections.privacy.body", {
        privacylink: (chunks) => (
          <Link href="/privacy" className="text-primary underline">
            {chunks}
          </Link>
        ),
      });
    case "pricing": {
      // MEH-3197: the same promises the price list makes, with the numbers
      // read from lib/pricing.js (never typed into the copy).
      const v = pricingValues;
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
              {t(`sections.pricing.${key}`, v)}
            </p>
          ))}
          <p>{t("sections.pricing.vat")}</p>
        </>
      );
    }
    case "orders":
    case "reviews":
    case "ai_orders":
      return (
        <>
          {PARAGRAPHS[id].map((key, i) => (
            <p key={key} className={i < PARAGRAPHS[id].length - 1 ? "mb-3" : undefined}>
              {t(`sections.${id}.${key}`)}
            </p>
          ))}
        </>
      );
    case "contact":
      return (
        <>
          {t("sections.contact.intro")}
          <br />
          <Envelope size={16} className="inline align-[-2px] text-primary" aria-hidden="true" /> <MailLink email={CONTACT_EMAIL} />
        </>
      );
    default:
      return null;
  }
}

// MEH-476 PR 3b2: async + setRequestLocale + getTranslations enables ● SSG.
export default async function TermsPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "terms" });
  const common = await getTranslations({ locale, namespace: "common" });
  const pricingValues = await pricingCopyValuesToday();
  return (
    <LegalPage
      contentsLabel={common("contents")}
      testId="terms-page"
      heading={t("heading")}
      dateLines={[t("date_label", { date: pageUpdated("terms", locale) })]}
      sections={SECTION_IDS.map((x) => ({
        // DOM ids use dashes, like /privacy («third-parties»); the copy key keeps the underscore.
        id: x.replace(/_/g, "-"),
        title: t(`sections.${x}.title`),
        body: renderBody(x, t, pricingValues),
      }))}
    />
  );
}
