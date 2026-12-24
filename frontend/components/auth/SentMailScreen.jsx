// @ts-check
"use client";

/**
 * Module:   SentMailScreen
 * Purpose:  The one screen after «we sent you a mail», for a forgotten password
 *           and for sign-up: what happened, the address that was typed (in the
 *           shape of the field it was typed in, with the way to fix it), what
 *           to do when nothing arrives, one way on. The same frame and the same
 *           edge as the form before it, so the form reads as answered and not
 *           as replaced by loose lines (Sapir 24/12, MEH-4467).
 * Does NOT: know whether an account exists. `message` reads the same for every
 *           address (MEH-328) and never carries the address itself.
 * Related:  app/[locale]/forgot-password/ForgotPasswordClient.jsx ·
 *           app/[locale]/register/RegisterClient.jsx
 */
import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import AuthSplitLayout from "@/components/auth/AuthSplitLayout";
import Button, { buttonLook } from "@/components/ui/Button";
import PageTitle from "@/components/ui/PageTitle";

/** @param {{ testId: string, message: import("react").ReactNode, messageTestId?: string, email: string, onEdit: () => void, help: import("react").ReactNode, next: { href: string, label: string, testId: string }, heroSrc?: string }} props */
export default function SentMailScreen({ testId, message, messageTestId, email, onEdit, help, next, heroSrc }) {
  const t = useTranslations("auth");
  const top = useRef(/** @type {HTMLDivElement | null} */ (null));
  // The pressed button is gone: a screen reader starts here, not at the top of the page.
  useEffect(() => top.current?.focus(), []);
  return (
    <AuthSplitLayout testId={testId} heroSrc={heroSrc}>
      <div ref={top} tabIndex={-1} className="grid gap-6 text-start outline-none">
        <div className="grid gap-2">
          <PageTitle kind="page">{t("register.consumer.email_sent.title")}</PageTitle>
          <p className="text-fg-muted" data-testid={messageTestId}>{message}</p>
        </div>
        <div className="grid gap-2">
          <p className="text-sm font-medium text-text">{t("sent_address.label")}</p>
          <div
            className="flex items-center justify-between gap-2 min-h-touch border border-border rounded-md bg-surface-card ps-3 pe-1"
            data-testid="sent-address"
          >
            <bdi dir="ltr" className="min-w-0 [overflow-wrap:anywhere] py-2 text-text">{email}</bdi>
            <Button
              variant="text"
              size="sm"
              className="shrink-0"
              onClick={onEdit}
              aria-label={t("sent_address.edit_label")}
              data-testid="sent-address-edit"
            >
              {t("sent_address.edit")}
            </Button>
          </div>
          <p className="text-sm text-fg-muted">{help}</p>
        </div>
        <Link href={next.href} data-testid={next.testId} className={`${buttonLook("outlined", "lg")} w-full`}>
          {next.label}
        </Link>
      </div>
    </AuthSplitLayout>
  );
}
