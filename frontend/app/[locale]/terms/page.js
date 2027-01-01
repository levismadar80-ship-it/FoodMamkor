// @ts-check
import { getTranslations, setRequestLocale } from "next-intl/server";
import { EnvelopeSimple } from "@phosphor-icons/react/ssr";
import { Link } from "@/i18n/navigation";
import { CONTACT_EMAIL } from "@/lib/env.client";
import LegalPage from "@/components/legal/LegalPage";
import { buildLegalPageMetadata } from "@/lib/legal-page-metadata";
import { BUSINESS_TERMS_PATH } from "@/lib/legal-paths";
import { pageUpdated } from "@/lib/page-dates";
import MailLink from "@/components/legal/TermsMailLink";
import TermsOperatorBlock from "@/components/legal/TermsOperatorBlock";
import Heading from "@/components/ui/Heading";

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

// MEH-4815: licensing, indemnity, the business's duty over customer details
// and pricing moved to /terms/business (terms/business/page.js), which is part
// of these terms; "business" is the section that points there.
const SECTION_IDS = [
  "operator",
  "service",
  "age",
  "responsibility",
  "verified",
  "report",
  "ip",
  "changes",
  "law",
  "privacy",
  "orders",
  "reviews",
  "ai_orders",
  "business",
  "conduct",
  "contact",
];

// MEH-4437: paragraph keys of the numbered sections 10–12 and 14 (12–14 before MEH-4815; Sapir approved 08/12/2026).
const PARAGRAPHS = {
  orders: ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8", "p9", "p10", "p11"],
  reviews: ["p1", "p2", "p3"],
  ai_orders: ["p1", "p2", "p3", "p4"],
  conduct: ["p1", "p2", "p3", "p4", "p5"],
};

function renderBody(id, t) {
  switch (id) {
    case "operator":
      return <TermsOperatorBlock t={t} />;
    case "service":
      return t.rich("sections.service.body", {
        b: (chunks) => <strong>{chunks}</strong>,
      });
    case "age":
      return t.rich("sections.age.body", {
        b: (chunks) => <strong>{chunks}</strong>,
      });
    case "responsibility":
      return (
        <>
          <p className="mb-3">{t("sections.responsibility.business")}</p>
          <p className="mb-3">{t("sections.responsibility.site")}</p>
          <p className="mb-3">{t("sections.responsibility.tell")}</p>
          <p>{t("sections.responsibility.law")}</p>
        </>
      );
    case "verified":
      // MEH-760: ADR-022 gate 3 — two-tier verification (§5.1–5.5).
      return (
        <>
          <p className="mb-3">{t("sections.verified.intro")}</p>
          <Heading level={3} size={4} className="mt-4 mb-2">
            {t("sections.verified.verified_badge_title")}
          </Heading>
          <p className="mb-3">{t("sections.verified.verified_badge_body")}</p>
          <Heading level={3} size={4} className="mt-4 mb-2">
            {t("sections.verified.certificates_title")}
          </Heading>
          <p className="mb-3">{t("sections.verified.certificates_body")}</p>
          <Heading level={3} size={4} className="mt-4 mb-2">
            {t("sections.verified.kashrut_title")}
          </Heading>
          <p className="mb-3">{t("sections.verified.kashrut_body")}</p>
          <Heading level={3} size={4} className="mt-4 mb-2">
            {t("sections.verified.declared_title")}
          </Heading>
          <p className="mb-3">{t("sections.verified.declared_body")}</p>
          <p>{t("sections.verified.no_supervision")}</p>
        </>
      );
    case "report":
      return (
        <>
          <p className="mb-3">{t("sections.report.intro")}</p>
          {/* 20px between the rows: two links with a 44px hit area follow each other. */}
          <ul className="list-disc ps-6 space-y-5">
            <li>{t("sections.report.item_page")}</li>
            <li>
              {t.rich("sections.report.item_email", {
                email: () => <MailLink email={CONTACT_EMAIL} />,
              })}
            </li>
            <li>
              {t.rich("sections.report.item_form", {
                contactlink: (chunks) => (
                  <Link href="/contact" className="tap-area text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current">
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
    case "business":
      return t.rich("sections.business.body", {
        link: (chunks) => (
          <Link href={BUSINESS_TERMS_PATH} className="text-primary underline">
            {chunks}
          </Link>
        ),
      });
    case "orders":
    case "reviews":
    case "ai_orders":
    case "conduct":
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
          <EnvelopeSimple size={16} className="inline align-[-2px] text-primary" aria-hidden="true" /> <MailLink email={CONTACT_EMAIL} />
          {/* The last line of the page (Sapir 26/12 chose the place and the words, MEH-4467).
              A plain text file, so an <a>, not the localised Link. */}
          <span className="mt-6 block text-sm" data-testid="terms-open-source">
            {t.rich("open_source", {
              link: (chunks) => (
                // eslint-disable-next-line design-system/no-html-anchor -- a text file outside the locale routes; ui/Link would add /en
                <a href="/third-party-licenses.txt" className="text-primary underline">
                  {chunks}
                </a>
              ),
            })}
          </span>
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
        body: renderBody(x, t),
      }))}
    />
  );
}
