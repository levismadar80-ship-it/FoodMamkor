// @ts-check
"use client";

/**
 * Module:   IdentityReauth
 * Purpose:  «Prove it is you» on /settings → security: a fresh Google or Apple
 *           sign-in, or the account's password. Deleting the account and the
 *           sign-in without a password ask for the same proof.
 * Touches:  Google's popup (lib/use-google-code-sign-in.js) · Apple's script.
 * Does NOT: check anything: the caller sends the proof and the server decides.
 * Related:  AccountDeleteCard.jsx (the Google and Apple buttons),
 *           OwnerPasskeyCard.jsx (IdentityProof).
 * History:  MEH-3248 (inside AccountDeleteCard); MEH-4467 (moved here).
 */

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { leftAppleWindow } from "@/lib/apple-sign-in-error";
import { formErrorMessage } from "@/lib/errors";
import { env } from "@/lib/env";
import { useGoogleCodeSignIn } from "@/lib/use-google-code-sign-in";
import GoogleButton from "@/components/ui/GoogleButton";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import PasswordField from "@/components/ui/PasswordField";
import Pressable from "@/components/ui/Pressable";

/** `user.oauth_provider` of /auth/me, by the name people know. */
export const PROVIDER_LABEL = { google: "Google", apple: "Apple" };
const APPLE_JS =
  "https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js";

/**
 * `whileOpen(fn)` runs `fn` only while the form is on the screen: a popup
 * finished after «ביטול» must not delete or change anything.
 */
function useWhileOpen() {
  const openRef = useRef(false);
  useEffect(() => {
    openRef.current = true;
    return () => {
      openRef.current = false;
    };
  }, []);
  /** @template T @param {(value: T) => (void | Promise<void>)} fn @returns {(value: T) => (void | Promise<void>)} */
  return (fn) => (value) => (openRef.current ? fn(value) : undefined);
}

/** @param {{ onToken: (token: string) => (void | Promise<void>), onError: (message: string) => void, testId: string }} props */
export function GoogleReauth({ onToken, onError, testId }) {
  const t = useTranslations("auth.oauth");
  const tError = useTranslations("error");
  const whileOpen = useWhileOpen();
  // MEH-3690: our own button; the code swap hands back the Google ID token
  // that the server re-checks, as the rendered button's did.
  const { start, busy } = useGoogleCodeSignIn(env.NEXT_PUBLIC_GOOGLE_CLIENT_ID, {
    onIdToken: whileOpen(onToken),
    onError: whileOpen((/** @type {unknown} */ err) => onError(formErrorMessage(err, tError, t("google_error")))),
  });
  return <GoogleButton onClick={start} loading={busy} label={t("google_continue")} testId={testId} />;
}

/** @param {{ onToken: (token: string) => (void | Promise<void>), onError: (message: string) => void, testId: string }} props */
export function AppleReauth({ onToken, onError, testId }) {
  const t = useTranslations("auth.oauth");
  const whileOpen = useWhileOpen();
  const clientId = env.NEXT_PUBLIC_APPLE_CLIENT_ID;
  useEffect(() => {
    if (!clientId) return;
    const script = document.createElement("script");
    script.src = APPLE_JS;
    script.async = true;
    script.addEventListener("load", () => {
      // @ts-ignore — AppleID is a global script.
      globalThis.AppleID?.auth.init({
        clientId,
        scope: "name email",
        redirectURI: env.NEXT_PUBLIC_APPLE_REDIRECT_URI || globalThis.location.origin,
        usePopup: true,
      });
    });
    document.body.append(script);
    return () => script.remove();
  }, [clientId]);
  // A second press opens a new window and ends the first one's sign-in: only
  // the last press has something to say.
  const presses = useRef(0);
  const signIn = async () => {
    presses.current += 1;
    const mine = presses.current;
    const failed = () => { if (mine === presses.current) whileOpen(onError)(t("apple_error")); };
    onError("");
    let res;
    try {
      // AppleID is a global script; its sign-in result is untyped.
      res = /** @type {any} */ (await /** @type {any} */ (globalThis).AppleID?.auth.signIn());
    } catch (error) {
      // She left the window: nothing to say, the prompt stays on screen.
      return leftAppleWindow(error) ? undefined : failed();
    }
    // No answer at all: Apple's script never arrived.
    const token = res?.authorization?.id_token;
    return token ? whileOpen(onToken)(token) : failed();
  };
  return (
    <Pressable
      type="button"
      onClick={signIn}
      data-testid={testId}
      className="w-full bg-black text-white py-3 rounded-sm font-medium"
    >
      {t("apple_continue")}
    </Pressable>
  );
}

/**
 * The proof the server asks of this account (`method` is the first of its
 * `proofs`): a password with a submit button, or a Google / Apple sign-in that
 * is the submit. `onProof` gets the request body.
 * @param {{
 *   id: string,
 *   method: "password" | "google" | "apple",
 *   onProof: (body: { password: string } | { id_token: string }) => (void | Promise<void>),
 *   onCancel: () => void,
 *   onError: (message: string) => void,
 *   submitLabel: string,
 *   danger?: boolean,
 *   busy: boolean,
 *   error: string | null,
 * }} props
 */
export function IdentityProof({ id, method, onProof, onCancel, onError, submitLabel, danger = false, busy, error }) {
  const t = useTranslations("settings.security.owner_passkey");
  const tPw = useTranslations("settings.security.password");
  const tCommon = useTranslations("settings.security.common");
  const tMissing = useTranslations("forms.missing");
  const tBack = useTranslations("common");
  const [password, setPassword] = useState("");
  const [empty, setEmpty] = useState(false);
  /** @param {string} id_token */
  const onToken = (id_token) => onProof({ id_token });
  const cancel = (
    <Button variant="ghost" size="sm" disabled={busy} onClick={onCancel}>{danger ? tBack("back") : tCommon("cancel")}</Button>
  );

  if (method !== "password") {
    return (
      <div className="space-y-3">
        <p className="text-sm text-fg-muted">{t("reauth_prompt", { provider: PROVIDER_LABEL[method] })}</p>
        <div className="sm:max-w-xs">
          {method === "google"
            ? <GoogleReauth onToken={onToken} onError={onError} testId={`${id}-google`} />
            : <AppleReauth onToken={onToken} onError={onError} testId={`${id}-apple`} />}
        </div>
        {error && <InlineMessage size="xs">{error}</InlineMessage>}
        {cancel}
      </div>
    );
  }
  return (
    <form
      noValidate
      className="space-y-3 sm:max-w-sm"
      onSubmit={(e) => {
        e.preventDefault();
        setEmpty(!password);
        if (password && !busy) onProof({ password });
        else document.getElementById(id)?.focus();
      }}
    >
      <PasswordField
        id={id}
        label={tPw("current_label")}
        required
        autoComplete="current-password"
        error={empty ? tMissing("password") : undefined}
        value={password}
        onChange={(e) => {
          setPassword(e.target.value);
          setEmpty(false);
        }}
        showLabel={tPw("eye_show_current")}
        hideLabel={tPw("eye_hide_current")}
      />
      {error && <InlineMessage size="xs">{error}</InlineMessage>}
      <div className="flex gap-2">
        <Button type="submit" variant={danger ? "danger" : "primary"} size="sm" loading={busy}>{submitLabel}</Button>
        {cancel}
      </div>
    </form>
  );
}
