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
import { useTranslations } from "next-intl";
import AuthFormLayout from "@/components/auth/AuthFormLayout";
import SentAddress from "@/components/auth/SentAddress";
import DoneMessage from "@/components/ui/DoneMessage";
import { uiNames } from "@/components/ui/UiNames";

/** @param {{ testId: string, message: import("react").ReactNode, messageTestId?: string, email: string, onEdit: () => void, help: import("react").ReactNode, next: { href: string, label: string, testId: string }, heroSrc?: string }} props */
export default function SentMailScreen({ testId, message, messageTestId, email, onEdit, help, next, heroSrc }) {
  const t = useTranslations("auth");
  return (
    <AuthFormLayout testId={testId} heroSrc={heroSrc}>
      <DoneMessage
        heading="page"
        title={t("register.consumer.email_sent.title")}
        body={message}
        bodyTestId={messageTestId}
        secondary={next}
      >
        <div className="grid gap-2">
          <SentAddress email={email} onEdit={onEdit} />
          <p className="text-sm text-fg-muted">{uiNames(help)}</p>
        </div>
      </DoneMessage>
    </AuthFormLayout>
  );
}
