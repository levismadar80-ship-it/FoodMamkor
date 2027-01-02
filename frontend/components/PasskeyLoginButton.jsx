// @ts-check
"use client";

/**
 * Module:   PasskeyLoginButton
 * Purpose:  «להיכנס בלי סיסמה» on /login (MEH-4467), only in a browser where a
 *           business owner added her device; marked «בפעם הקודמת» when that is
 *           how she signed in last.
 * Touches:  lib/auth-context.js loginWithPasskey (the routes and the device's
 *           window) · lib/owner-passkey.js (what this browser remembers).
 * Does NOT: show for anyone else: nobody meets a button that cannot work.
 * States:   server HTML: always there, and hidden until <html> carries
 *           data-passkey-device (lib/prehydration-flags-inline.js), so it is
 *           in its place from the first paint; from hydration on React decides.
 *           Window closed → nothing happens · refused → said here, also when the
 *           button itself leaves (a device removed in the settings).
 * History:  MEH-4467 (creation; mockup approved by Sapir 24/12/2026).
 */

import { useState } from "react";
import { Fingerprint } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import ButtonSpinner from "@/components/ui/ButtonSpinner";
import InlineMessage from "@/components/ui/InlineMessage";
import Pressable from "@/components/ui/Pressable";
import { useAuth } from "@/lib/auth-context";
import { formErrorMessage } from "@/lib/errors";
import { passkeyPromptClosed, readPasskeyDevice } from "@/lib/owner-passkey";
import { useHydrated, useStoredValue } from "@/lib/use-client-store";
import { passkeysSupported } from "@/lib/webauthn";
import { uiNames } from "@/components/ui/UiNames";

/** @param {{ onSuccess: (me: any) => void, onStart: () => void }} props */
export default function PasskeyLoginButton({ onSuccess, onStart }) {
  const t = useTranslations("auth.login");
  const tError = useTranslations("error");
  const { loginWithPasskey } = useAuth();
  const hydrated = useHydrated();
  const remembered = useStoredValue(readPasskeyDevice, null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const message = error && <InlineMessage className="mt-2 text-start" data-testid="passkey-login-error">{error}</InlineMessage>;
  if (hydrated && !(remembered && passkeysSupported())) return message;

  const signIn = async () => {
    onStart();
    setError(null);
    setBusy(true);
    try {
      onSuccess(await loginWithPasskey());
    } catch (err) {
      if (!passkeyPromptClosed(err)) setError(formErrorMessage(err, tError, tError("generic")));
    } finally {
      setBusy(false);
    }
  };

  return (
    // The mark is on the outer box: hidden inside it, the box would still take a gap of the form's grid.
    <div data-passkey-only={hydrated ? undefined : ""}>
      <div className="relative">
        <Pressable
          type="button"
          onClick={signIn}
          disabled={busy}
          aria-busy={busy || undefined}
          aria-describedby={remembered === "last" ? "passkey-last" : undefined}
          data-testid="passkey-login"
          className="w-full min-h-touch px-3 bg-surface text-text border border-primary rounded-sm font-medium flex items-center justify-center gap-2.5 hover:bg-background-alt transition disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-primary"
        >
          {busy ? <ButtonSpinner /> : <Fingerprint size={20} className="text-primary" aria-hidden="true" />}
          <span>{t("passkey_cta")}</span>
        </Pressable>
        {(!hydrated || remembered === "last") && (
          <span
            id="passkey-last"
            data-passkey-last={hydrated ? undefined : ""}
            className="pointer-events-none absolute -top-3 start-4 rounded-full border border-primary bg-green-50 px-2.5 py-0.5 text-xs font-medium text-primary"
          >
            {t("passkey_last")}
          </span>
        )}
      </div>
      {uiNames(message)}
    </div>
  );
}
