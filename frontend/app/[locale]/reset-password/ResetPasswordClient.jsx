// @ts-check
"use client";

import { Suspense, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { LinkBreak } from "@phosphor-icons/react";
import { useRouter } from "@/i18n/navigation";
import { Link } from "@/i18n/navigation";
import AuthFormLayout from "@/components/auth/AuthFormLayout";
import StatusPage from "@/components/StatusPage";
import DoneMessage from "@/components/ui/DoneMessage";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { blockedRequestMessage } from "@/lib/errors";
import { useResetAfterSend } from "@/lib/use-reset-after-send";
import { useKeyedRead } from "@/lib/use-keyed-read";
import PasswordInput from "@/components/PasswordInput";
import { firstFailureMessage } from "@/lib/password-messages";
import { PASSWORD_MIN_LENGTH } from "@/lib/validators";
import BrandLoader from "@/components/BrandLoader";
import Button from "@/components/ui/Button";
import PasswordField from "@/components/ui/PasswordField";
import InlineMessage from "@/components/ui/InlineMessage";
import { uiNames } from "@/components/ui/UiNames";

export default function ResetPasswordClient() {
  const t = useTranslations();
  return (
    <Suspense
      fallback={
        <BrandLoader label={t("auth.passwordRecovery.reset.loading")} className="max-w-md mx-auto px-4 py-12" />
      }
    >
      <ResetPasswordForm />
    </Suspense>
  );
}

function ResetPasswordForm() {
  const t = useTranslations();
  // MEH-628: scoped translator for password-policy failure copy.
  const tValidation = useTranslations("auth.passwordValidation");
  const tError = useTranslations("error");
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get("token") || "";

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  // MEH-474: separate flag for "show request-new-link" replaces the prior
  // error.includes("קישור") substring check so behavior survives locale switch.
  const [isLinkError, setIsLinkError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  // The page is kept alive after the move to /login: Back would show «עוד רגע
  // בדף הכניסה» with no move coming.
  const moveTimer = useRef(/** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined));
  const sentRef = useResetAfterSend(() => {
    // She left by herself inside the 2 seconds: do not pull her to /login.
    clearTimeout(moveTimer.current);
    setDone(false);
    setPassword("");
    setConfirm("");
  });
  // A dead link says so on arrival, not after two passwords were typed. Any
  // other failure (network, limit) leaves the form; the submit checks again.
  const link = useKeyedRead(token || null, async () => api.post("/auth/reset-password/check", { token }));
  const linkAnswer = /** @type {any} */ (link.error)?.response;
  const linkStatus = linkAnswer?.status;
  let deadLink = token ? null : "auth.passwordRecovery.reset.invalid_link";
  // A backend without the check route also answers 404 (FastAPI's «Not Found»):
  // that says nothing about the link, so the form stays.
  if (linkStatus === 404 && linkAnswer?.data?.detail !== "Not Found") {
    deadLink = "auth.passwordRecovery.reset.invalid_link";
  }
  if (linkStatus === 410) deadLink = "auth.passwordRecovery.reset.expired_link";

  // A check that answers after the password changed must not cover the success.
  if (deadLink && !done) {
    return (
      <StatusPage
        testid="reset-password-page"
        icon={LinkBreak}
        title={<span role="alert">{t(deadLink)}</span>}
        body={t("auth.passwordRecovery.reset.invalid_link_body")}
        primary={{ href: "/forgot-password", label: t("auth.passwordRecovery.reset.request_new_link") }}
      />
    );
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setIsLinkError(false);
    if (password.length < PASSWORD_MIN_LENGTH) {
      document.getElementById("pw-password")?.focus();
      setError(
        t("auth.passwordRecovery.reset.errors.too_short", {
          min: PASSWORD_MIN_LENGTH,
        }),
      );
      return;
    }
    if (password !== confirm) {
      document.getElementById("reset-confirm")?.focus();
      setError(t("auth.passwordRecovery.reset.errors.mismatch"));
      return;
    }
    setLoading(true);
    try {
      await api.post("/auth/reset-password", { token, new_password: password });
      sentRef.current = true;
      setDone(true);
      moveTimer.current = setTimeout(() => router.push("/login?reset=1"), 2000);
    } catch (err) {
      const status = err.response?.status;
      const detail = err.response?.data?.detail;
      if (status === 404) {
        setError(t("auth.passwordRecovery.reset.errors.invalid_token"));
        setIsLinkError(true);
      } else if (status === 410) {
        setError(t("auth.passwordRecovery.reset.errors.expired_token"));
        setIsLinkError(true);
      } else if (
        status === 422 &&
        detail &&
        typeof detail === "object" &&
        Array.isArray(detail.failures)
      ) {
        // MEH-306: backend ships {failures: ["too_short"|"too_common"|"same_as_current"]}.
        // same_as_current can only fire here (server-only check via current_hash) —
        // PasswordInput's checklist shows a "נבדק בשרת" pending tile pre-submit.
        setError(firstFailureMessage(detail.failures, tValidation));
      } else {
        // Only a lost connection and a rate limit are named; the server's other
        // words are not written for this screen.
        setError(blockedRequestMessage(err, tError) || t("auth.passwordRecovery.reset.errors.generic"));
      }
    } finally {
      setLoading(false);
    }
  };

  // MEH-2568: the shared account form page (AuthFormLayout) instead of a white card
  // with a leaf badge. Copy unchanged.
  if (done) {
    return (
      <AuthFormLayout testId="reset-password-page">
        <DoneMessage
          heading="page"
          title={t("auth.passwordRecovery.reset.success_title")}
          body={t("auth.passwordRecovery.reset.success_subtitle")}
          // The move to /login is a timer; the button is the way on when it stalls.
          secondary={{ href: "/login?reset=1", label: t("auth.passwordRecovery.reset.success_cta") }}
        />
      </AuthFormLayout>
    );
  }

  return (
    <AuthFormLayout
      testId="reset-password-page"
      title={t("auth.passwordRecovery.reset.title")}
      subtitle={t("auth.passwordRecovery.reset.subtitle", {
        min: PASSWORD_MIN_LENGTH,
      })}
    >
      <form noValidate onSubmit={handleSubmit} className="space-y-4 text-start">
        {/* MEH-306: PasswordInput owns the new-password input + eye toggle
              + live policy preview (length, breach). showCurrentPasswordReuse
              renders a "נבדק בשרת" pending tile because the server is the
              only authority on reuse (current_hash isn't exposed here). */}
        <PasswordInput
          name="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={t("auth.passwordRecovery.reset.password_placeholder")}
          ariaLabel={t("auth.passwordRecovery.reset.password_aria")}
          showCurrentPasswordReuse={true}
        />

        <PasswordField
          id="reset-confirm"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          placeholder={t("auth.passwordRecovery.reset.confirm_placeholder")}
          aria-label={t("auth.passwordRecovery.reset.confirm_placeholder")}
          required
          showLabel={t("auth.passwordRecovery.reset.toggle_show")}
          hideLabel={t("auth.passwordRecovery.reset.toggle_hide")}
        />

        {error && (
          <InlineMessage as="div" className="text-center">
            <p>{uiNames(error)}</p>
            {isLinkError && (
              <Link
                href="/forgot-password"
                className="tap-area text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current text-xs mt-1 block"
              >
                {t("auth.passwordRecovery.reset.request_new_link")}
              </Link>
            )}
          </InlineMessage>
        )}

        <Button
          type="submit"
          disabled={loading}
          variant="primary" size="lg" className="w-full"
        >
          {loading
            ? t("auth.passwordRecovery.reset.submit_updating")
            : t("auth.passwordRecovery.reset.submit")}
        </Button>
      </form>
    </AuthFormLayout>
  );
}
