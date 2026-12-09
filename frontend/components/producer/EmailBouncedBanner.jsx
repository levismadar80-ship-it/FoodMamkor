// @ts-check
"use client";

/**
 * Module:   EmailBouncedBanner (owner dashboard Overview)
 * Purpose:  Tells a business owner that our emails to her address bounce, and
 *           what to do: change the address in /settings, or (a Google / Apple
 *           account, whose address cannot change here) write to us.
 *           Refs MEH-4259, Sapir's choice 09/12/2026 after «דבש הרמה».
 * Touches:  GET /users/me/email-status (users_me.py), derived from the Resend
 *           events in email_events, so it disappears by itself once a later
 *           email is delivered.
 * Does NOT: send anything. The owner's one WhatsApp message goes from the
 *           Resend webhook (email_failure_digest.tell_owner).
 * Related:  ChangesRequestedBanner.jsx (the same tinted-banner shape);
 *           app/[locale]/settings/page.jsx `#email-change` (EmailChangeForm opens itself).
 */

import { useTranslations } from "next-intl";
import { EnvelopeSimple } from "@phosphor-icons/react";
import { useUserApi } from "@/lib/use-api";
import Link from "@/components/ui/Link";
import Button from "@/components/ui/Button";

/**
 * On /settings (every account, PR 3 of MEH-4259) the banner sits above the
 * email field itself, so it drops the «update» link (`onSettings`) and, with no
 * support sheet there, sends a Google / Apple account to /contact.
 * @param {{ onSupport?: () => void, onSettings?: boolean }} props
 */
export default function EmailBouncedBanner({ onSupport, onSettings = false }) {
  const t = useTranslations("dashboard.producer.email_bounced");
  // REUSES: frontend/app/[locale]/order/[id]/OrderProblemHelp.jsx:37 — one «כתבו לנו» key site-wide
  const tContact = useTranslations("errors.boundary");
  // A failed read shows nothing: the banner is a hint, never a blocker.
  const { data: status } = useUserApi("/users/me/email-status");

  if (!status?.undeliverable) return null; // loading, error or fine → 0 DOM

  return (
    <div
      className="bg-accent/10 border border-accent/30 rounded-lg p-4 mb-6"
      role="status"
      data-testid="email-bounced-banner"
    >
      <div className="flex items-start gap-3">
        <EnvelopeSimple size={20} weight="fill" className="text-accent shrink-0 mt-0.5" aria-hidden="true" />
        <div className="min-w-0">
          <p className="font-semibold text-text mb-1">{t("title")}</p>
          <p className="text-text text-sm mb-3">
            {t(status.can_change ? "body" : "body_oauth", { email: status.email })}
          </p>
          {status.can_change ? (
            !onSettings && (
              <Link href="/settings#email-change" className="text-sm font-semibold">
                {t("cta_change")}
              </Link>
            )
          ) : onSupport ? (
            <Button variant="outlined" size="sm" onClick={onSupport}>
              {tContact("contact_link")}
            </Button>
          ) : (
            <Link href="/contact" className="text-sm font-semibold">
              {tContact("contact_link")}
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
