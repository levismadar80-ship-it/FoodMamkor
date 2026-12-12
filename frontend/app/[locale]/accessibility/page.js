// @ts-check
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Envelope, Phone } from "@phosphor-icons/react/ssr";
import { CONTACT_EMAIL } from "@/lib/env.client";
import LegalPage from "@/components/legal/LegalPage";
import { buildLegalPageMetadata } from "@/lib/legal-page-metadata";
import { pageUpdated } from "@/lib/page-dates";
import ExternalLink from "@/components/ui/ExternalLink";
import EmailAddress from "@/components/ui/EmailAddress";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// MEH-475 PR-C4b/chunk-2: accessibility statement i18n. Same pattern as
// PR #736 (getTranslations in generateMetadata + namespace-scoped t())
// extended with t.rich() for bodies that embed <strong>/<a> markup.
// MEH-476 PR 3b2: per-page hreflang via buildAlternates.
export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildLegalPageMetadata(locale, { namespace: "accessibility", path: "/accessibility" });
}

const FEATURE_KEYS = [
  "rtl",
  "contrast",
  "alt",
  "keyboard",
  "labels",
  "fonts",
  "semantic",
];

const SECTIONS = [
  {
    id: "commitment",
    renderBody: (t) =>
      t.rich("sections.commitment.body", {
        law: (chunks) => <strong>{chunks}</strong>,
      }),
  },
  {
    id: "standard",
    renderBody: (t) =>
      t.rich("sections.standard.body", {
        standard: (chunks) => <strong>{chunks}</strong>,
        wcag: (chunks) => (
          <ExternalLink
            href="https://www.w3.org/WAI/WCAG21/quickref/"
            newTab
            className="text-primary underline"
            dir="ltr"
          >
            {chunks}
          </ExternalLink>
        ),
      }),
  },
  {
    id: "features",
    renderBody: (t) => (
      <ul className="list-disc ps-6 space-y-2">
        {FEATURE_KEYS.map((k) => (
          <li key={k}>{t(`sections.features.item_${k}`)}</li>
        ))}
      </ul>
    ),
  },
  {
    id: "gaps",
    renderBody: (t) => t("sections.gaps.body"),
  },
  {
    id: "contact",
    renderBody: (t) => (
      <>
        {t("sections.contact.intro")}
        <br />
        <strong>{t("sections.contact.coordinator_label")}</strong>{" "}
        {t("sections.contact.coordinator_value")}
        <br />
        <Envelope size={16} className="inline align-[-2px] text-primary" aria-hidden="true" />{" "}
        <ExternalLink
          href={`mailto:${CONTACT_EMAIL}`}
          className="text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current"
          dir="ltr"
        >
          <EmailAddress email={CONTACT_EMAIL} />
        </ExternalLink>
        <br />
        {/* MEH-1074 legal review (12/07): named coordinator + real phone line
            restored per תקנות שוויון זכויות (requires a named contact + phone).
            The number is the approved business WhatsApp line. */}
        <Phone size={16} className="inline align-[-2px] text-primary" aria-hidden="true" />{" "}
        <strong>{t("sections.contact.phone_label")}</strong>{" "}
        <ExternalLink
          href="tel:+972552553744"
          className="text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current"
          dir="ltr"
        >
          055-255-3744
        </ExternalLink>
        <br />
        <span className="text-sm text-fg-muted">
          {t("sections.contact.footnote")}
        </span>
      </>
    ),
  },
  {
    id: "authority",
    renderBody: (t) =>
      t.rich("sections.authority.body", {
        link: (chunks) => (
          <ExternalLink
            href="https://www.gov.il/he/departments/accessibility"
            newTab
            className="text-primary underline"
          >
            {chunks}
          </ExternalLink>
        ),
      }),
  },
];

// MEH-476 PR 3b2: setRequestLocale + getTranslations (async variant) enables
// static rendering with next-intl per official docs. Previously this page
// used useTranslations (sync hook) which forced ƒ Dynamic at the layout level.
export default async function AccessibilityPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "accessibility" });
  return (
    <LegalPage
      testId="accessibility-page"
      heading={t("heading")}
      // MEH-1059 (תקנה 35): statement update date + last-check date.
      dateLines={[t("statement_date", { date: pageUpdated("accessibility", locale) }), t("date_label")]}
      sections={SECTIONS.map((x) => ({
        id: x.id,
        title: t(`sections.${x.id}.title`),
        body: x.renderBody(t),
      }))}
    />
  );
}
