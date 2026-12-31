// @ts-check
"use client";

// MEH-4432: the email address a business added confirms it wants the
// business's new orders (ADR-045 §2), by a button click, never on open.

import { useTranslations } from "next-intl";
import EmailLinkConfirm from "@/components/EmailLinkConfirm";
import { Link } from "@/i18n/navigation";
import { uiNames } from "@/components/ui/UiNames";

/** @param {{ token: string }} props */
export default function VerifyClient({ token }) {
  const t = useTranslations("order_destination_verify");
  const tu = useTranslations("newsletter_unsubscribe");
  return (
    <EmailLinkConfirm
      token={token}
      endpoint="/order-destinations/verify"
      testid="order-destination-verify"
      copy={{
        title: t("title"),
        // The person here is often not the owner who typed the address: they
        // read what is kept about them before they confirm (MEH-4467).
        body: (
          <>
            {uiNames(t("body"))}{" "}
            {t.rich("privacy", {
              link: (chunks) => (
                <Link href="/privacy" className="whitespace-nowrap underline">
                  {chunks}
                </Link>
              ),
            })}
          </>
        ),
        button: t("button"),
        successTitle: t("success_title"),
        successBody: t("success_body"),
        errorTitle: tu("error_title"),
        home: tu("cta_home"),
      }}
    />
  );
}
