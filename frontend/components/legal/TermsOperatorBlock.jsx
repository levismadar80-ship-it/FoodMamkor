// @ts-check
/**
 * Module:   TermsOperatorBlock
 * Purpose:  Who runs the site (operator, trade name, contact), the first
 *           section of /terms and of /terms/business.
 * Does NOT: fetch its strings: the caller passes the `terms` translator.
 * Related:  app/[locale]/terms/page.js, app/[locale]/terms/business/page.js.
 * History:  MEH-630 (the block), MEH-4815 (shared by the business terms).
 */
import { CONTACT_EMAIL } from "@/lib/env.client";
import MailLink from "@/components/legal/TermsMailLink";

/** @param {{ t: (key: string) => string }} props the `terms` namespace translator */
export default function TermsOperatorBlock({ t }) {
  return (
    <>
      <p className="mb-3">
        <strong>{t("sections.operator.operator_label")}</strong> {t("sections.operator.operator_value")}
      </p>
      <p className="mb-3">
        <strong>{t("sections.operator.trade_label")}</strong> {t("sections.operator.trade_value")}
      </p>
      <p>
        <strong>{t("sections.operator.contact_label")}</strong> <MailLink email={CONTACT_EMAIL} />
      </p>
    </>
  );
}
