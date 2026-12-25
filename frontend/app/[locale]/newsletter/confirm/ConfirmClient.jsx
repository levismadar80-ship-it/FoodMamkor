// @ts-check
"use client";

import { useTranslations } from "next-intl";
import EmailLinkConfirm from "@/components/EmailLinkConfirm";
import { ConfirmNewsletterNewsletterConfirmPostResponse as ConfirmOut } from "@/lib/generated/api.zod";

/**
 * MEH-3300 (D13): newsletter double opt-in landing. The states, the click
 * (never on mount) and the token stripping live in
 * components/EmailLinkConfirm.jsx since MEH-4432.
 *
 * @param {{ token: string }} props
 */
export default function ConfirmClient({ token }) {
  const t = useTranslations("newsletter_confirm");
  const tu = useTranslations("newsletter_unsubscribe");
  return (
    <EmailLinkConfirm
      token={token}
      endpoint="/newsletter/confirm"
      testid="newsletter-confirm"
      parse={(data) => ConfirmOut.parse(data)}
      copy={{
        title: t("title"),
        // The click is the consent, so the page says what it is to (MEH-4467).
        body: t("body"),
        button: t("button"),
        successTitle: t("success_title"),
        successBody: t("success_body"),
        errorTitle: tu("error_title"),
        errorBody: tu("error_body"),
        home: tu("cta_home"),
      }}
    />
  );
}
