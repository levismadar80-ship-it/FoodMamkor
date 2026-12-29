// @ts-check
"use client";

import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { Link } from "@/i18n/navigation";
import AuthFormLayout from "@/components/auth/AuthFormLayout";
import SentMailScreen from "@/components/auth/SentMailScreen";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { takeCarriedEmail } from "@/lib/carried-email";
import { formErrorMessage } from "@/lib/errors";
import { humanCheck } from "@/lib/human-check";
import { useResetAfterSend } from "@/lib/use-reset-after-send";
import Input from "@/components/ui/Input";
import EmailAddress from "@/components/ui/EmailAddress";
import CollectionNotice from "@/components/CollectionNotice";
import { CONTACT_EMAIL } from "@/lib/env.client";
import Button from "@/components/ui/Button";
import BackLink from "@/components/ui/BackLink";
import InlineMessage from "@/components/ui/InlineMessage";
import { useMissingFields } from "@/lib/use-missing-fields";
import { validateEmail } from "@/lib/validators";

export default function ForgotPasswordClient() {
  const t = useTranslations();
  const tError = useTranslations("error");
  const [email, setEmail] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  // The page is kept alive on the way out: coming back after a typo in the
  // address must find the field, not the old «sent» box.
  const sentRef = useResetAfterSend(() => {
    setSubmitted(false);
    setEmail("");
  });

  // MEH-4467: what she typed on the sign-in page. In an effect, since the page is
  // kept alive and she may come back to it with another address.
  useEffect(() => {
    const typed = takeCarriedEmail();
    if (typed) setEmail(typed);
  }, []);

  const missing = useMissingFields([
    { id: "forgot-email", problem: !validateEmail(email) && t(`forms.missing.${email.trim() ? "email_invalid" : "email"}`) },
  ]);

  // MEH-4467: a typo in the address is the usual reason no mail arrives, so the
  // sent screen shows what was typed and goes back to it, filled in. The same
  // for every address: nothing here says whether an account exists.
  const editAddress = () => {
    sentRef.current = false;
    flushSync(() => setSubmitted(false));
    document.getElementById("forgot-email")?.focus();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (missing.stop()) return;
    setError("");
    setLoading(true);
    try {
      await api.post("/auth/forgot-password", { email }, ...(await humanCheck("forgot_password", e.currentTarget)));
      sentRef.current = true;
      setSubmitted(true);
    } catch (/** @type {any} */ err) {
      setError(formErrorMessage(err, tError, t("auth.passwordRecovery.forgot.errors.send_failed")));
    } finally {
      setLoading(false);
    }
  };

  if (submitted) {
    return (
      <SentMailScreen
        testId="forgot-password-page"
        // MEH-215 journey C: the anti-enumeration ack (MEH-328), the same text
        // for a known and an unknown address.
        message={t("auth.passwordRecovery.forgot.success_main")}
        messageTestId="forgot-sent"
        email={email}
        onEdit={editAddress}
        help={
          <>
            {t("auth.passwordRecovery.forgot.success_contact_prefix")}{" "}
            {/* MEH-2832: the way to reach us is the /contact form, not a
                mailto. The visible address stays as the link text. */}
            <Link
              href="/contact"
              className="inline-block text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current"
              dir="ltr"
            >
              <EmailAddress email={CONTACT_EMAIL} />
            </Link>
          </>
        }
        next={{
          href: "/login",
          label: t("auth.passwordRecovery.forgot.back_to_login"),
          testId: "forgot-back-to-login",
        }}
      />
    );
  }

  // MEH-2568: the shared account form page (AuthFormLayout) instead of a white card
  // with a leaf badge. Copy and testids unchanged.
  return (
    <AuthFormLayout
      testId="forgot-password-page"
      title={t("auth.passwordRecovery.forgot.title")}
      subtitle={t("auth.passwordRecovery.forgot.subtitle")}
    >
      <form noValidate onSubmit={handleSubmit} className="space-y-4 text-start">
        {/* MEH-1145 Wave E1: plain email field → ui/Input (placeholder-only,
              no label invented; recipe converges to the canon). */}
        <Input
          id="forgot-email"
          error={missing.of("forgot-email")}
          data-testid="forgot-email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={t("auth.passwordRecovery.forgot.email_placeholder")}
          aria-label={t("auth.passwordRecovery.forgot.email_placeholder")}
          required
          dir="ltr"
        />
        {/* MEH-1981: notice-at-collection — purpose of the one field this
              form takes. Copy approved verbatim 02/09 (rule 22). */}
        <CollectionNotice
          message={t("privacy.collection_notice.password_reset")}
          linkLabel={t("auth.register.consumer.terms.privacy_link")}
          testId="forgot-collection-notice"
        />
        {error && (
          <InlineMessage className="text-center">
            {error}
          </InlineMessage>
        )}
        <Button
          type="submit"
          data-testid="forgot-submit"
          disabled={loading}
          variant="primary" size="lg" className="w-full"
        >
          {loading
            ? t("auth.passwordRecovery.forgot.submit_sending")
            : t("auth.passwordRecovery.forgot.submit")}
        </Button>
        <p className="text-center text-sm text-fg-muted">
          <BackLink href="/login" data-testid="forgot-back-to-login" label={t("auth.passwordRecovery.forgot.back_to_login")} />
        </p>
      </form>
    </AuthFormLayout>
  );
}
