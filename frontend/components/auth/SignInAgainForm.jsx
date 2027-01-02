// @ts-check
"use client";
/**
 * Module:   SignInAgainForm
 * Purpose:  Every way to sign in that /login has (Google, Apple, email and
 *           password, the recovery code), without leaving the page.
 * Does NOT: say where to go next: once signed in, lib/auth-context.js closes
 *           the cover and the page is there. Offer to open an account.
 * Related:  app/[locale]/login/LoginClient.jsx (the page; the same buttons,
 *           consent line and error texts), components/auth/SignInAgain.jsx.
 */
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import AppleAuthButton from "@/components/AppleAuthButton";
import BlockedAccountMessage from "@/components/auth/BlockedAccountMessage";
import GoogleAuthButton from "@/components/GoogleAuthButton";
import { OAuthTermsLine, OrDivider } from "@/components/OAuthTermsLine";
import PasskeyRecoveryPanel from "@/components/PasskeyRecoveryPanel";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import EmailField from "@/components/ui/EmailField";
import PasswordField from "@/components/ui/PasswordField";
import { PasskeyStepRequired, useAuth } from "@/lib/auth-context";
import { env } from "@/lib/env";
import { formErrorMessage, isBlockedAccountError } from "@/lib/errors";
import { oauthTermsKey } from "@/lib/oauth-terms-key";
import { validateEmail } from "@/lib/validators";
import { NEW_WINDOW_ID } from "@/components/ui/NewWindowHint";

const google = Boolean(env.NEXT_PUBLIC_GOOGLE_CLIENT_ID);
const apple = Boolean(env.NEXT_PUBLIC_APPLE_CLIENT_ID);

export default function SignInAgainForm() {
  const t = useTranslations("auth.login");
  const tError = useTranslations("error");
  // Full key name: this window opens on any page, and the root ships only
  // these words of `forms` (lib/client-messages.js).
  const tRoot = useTranslations();
  const { login, passkeyTicket } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(/** @type {{ text: string, blocked: boolean } | null} */ (null));
  const emailInvalid = tried && !validateEmail(email);
  const passwordError = tried && !password ? tRoot("forms.missing.password") : undefined;

  /** @param {string} text @param {unknown} [err] */
  const failed = (text, err) => setError({ text, blocked: isBlockedAccountError(err) });

  /** @param {import("react").FormEvent<HTMLFormElement>} e */
  const submit = async (e) => {
    e.preventDefault();
    setTried(true);
    setError(null);
    // Read from the form: Chrome hides an autofilled value from React until a tap.
    const fields = new FormData(e.currentTarget);
    const typedEmail = String(fields.get("email") ?? "");
    const typedPassword = String(fields.get("password") ?? "");
    setEmail(typedEmail);
    setPassword(typedPassword);
    if (!validateEmail(typedEmail) || !typedPassword) {
      const id = validateEmail(typedEmail) ? "again-password" : "again-email";
      document.getElementById(id)?.focus();
      return;
    }
    setBusy(true);
    try {
      await login(typedEmail, typedPassword);
    } catch (err) {
      if (err instanceof PasskeyStepRequired) return; // the recovery code takes over
      failed(formErrorMessage(err, tError, tError("generic")), err);
    } finally {
      setBusy(false);
    }
  };

  if (passkeyTicket) return <PasskeyRecoveryPanel onSignedIn={() => {}} />;

  return (
    <div className="grid gap-4">
      {google && <GoogleAuthButton termsAccepted onError={failed} />}
      {apple && <AppleAuthButton termsAccepted onError={failed} />}
      {(google || apple) && (
        <>
          <OAuthTermsLine
            termsKey={oauthTermsKey(google, apple)}
            testId="again-oauth-terms"
            className="text-sm leading-relaxed text-fg-muted"
          />
          <OrDivider className="" labelClassName="bg-background" />
        </>
      )}
      <form onSubmit={submit} noValidate className="grid gap-4">
        <EmailField
          id="again-email"
          name="email"
          invalid={emailInvalid}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="username"
          required
        />
        <PasswordField
          id="again-password"
          name="password"
          label={t("password_label")}
          error={passwordError}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          showLabel={t("password_show")}
          hideLabel={t("password_hide")}
          required
        />
        <Link
          href="/forgot-password"
          target="_blank"
          aria-describedby={NEW_WINDOW_ID}
          className="tap-area justify-self-start text-sm font-medium text-primary text-link"
        >
          {t("forgot_password")}
        </Link>
        {error && (
          <InlineMessage data-testid="again-error">
            {error.blocked ? <BlockedAccountMessage newTab /> : error.text}
          </InlineMessage>
        )}
        <Button type="submit" size="lg" loading={busy} data-testid="again-submit" className="w-full">
          {t("submit")}
        </Button>
      </form>
    </div>
  );
}
