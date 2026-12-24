// @ts-check
"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import api from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { detailToMessage } from "@/lib/errors";
import { clearOwnerInviteToken } from "@/lib/claim-token";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import InlineMessage from "@/components/ui/InlineMessage";
import OwnerInviteConsents from "./OwnerInviteConsents";
import Pressable from "@/components/ui/Pressable";
import SHARED from "@/lib/server-constants.json";

/**
 * Module:   OwnerInviteExistingAccount
 * Purpose:  The invite form for an owner who is ALREADY signed in (MEH-3256,
 *           grill retro D8). Until now the page only created a new account, so
 *           an owner who had once signed up as a consumer was told «האימייל
 *           הזה כבר רשום» and had no way forward. Here she proves the account's
 *           own address with a code, signs the same consents, and the business
 *           moves onto the account she already has.
 * Touches:  POST /auth/owner-invite/email-code-existing ·
 *           POST /auth/owner-invite/accept-existing
 *           (backend/app/routers/producer_owner_invite_existing.py).
 * Does NOT: take an address or a password — the code goes to the account's
 *           own address and her password is untouched. Does not decide who may
 *           accept: an admin account or one that already has a business is
 *           refused by the server, and its Hebrew reason is shown as is.
 * Related:  ./OwnerInviteClient.jsx (the new-account form, which renders this
 *           one when a user is signed in) · ./OwnerInviteConsents.jsx.
 * History:  MEH-3256 (creation); MEH-3675 (a fresh Google sign-in on this page
 *           stands in for the code — the server checks it is fresh and is
 *           this account's Google identity; a refusal falls back to the code).
 */

/**
 * @param {{
 *   token: string,
 *   invite: { requires_farmer_declaration?: boolean, will_publish?: boolean },
 *   accountEmail: string,
 *   onInvalid: () => void,
 *   googleCredential?: string|null,
 *   onGoogleExpired?: () => void,
 * }} props
 */
export default function OwnerInviteExistingAccount({
  token,
  invite,
  accountEmail,
  onInvalid,
  googleCredential = null,
  onGoogleExpired,
}) {
  const t = useTranslations("owner_invite");
  const tReg = useTranslations("auth.register.producer");
  const tErr = useTranslations("error");
  const router = useRouter();
  const { refreshUser, logout } = useAuth();

  const [codeSent, setCodeSent] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);
  const [code, setCode] = useState("");
  // MEH-3662: one box carries both the terms and the declaration.
  const [consented, setConsented] = useState(false);
  const [farmer, setFarmer] = useState(false);
  const [message, setMessage] = useState(/** @type {string|null} */ (null));
  const [submitting, setSubmitting] = useState(false);

  const farmerRequired = Boolean(invite?.requires_farmer_declaration);
  // MEH-3675: she signed in with Google on this page a moment ago, so that
  // sign-in proves the mailbox and the code step is skipped. Only the server
  // decides whether it still counts (≤ 5 minutes, this account's Google).
  const viaGoogle = Boolean(googleCredential);
  const proofReady = viaGoogle || (codeSent && Boolean(code.trim()));
  // An address is a left-to-right run inside a Hebrew sentence; FSI…PDI (the
  // plain-text twin of <bdi>) keeps it from trading places with the words
  // around it.
  const isolated = `\u2068${accountEmail}\u2069`;
  const submitLabel = t(invite?.will_publish ? "submit_publish" : "submit");

  /** @param {any} error @param {string} fallback */
  const fail = (error, fallback) => {
    // One 404 for every dead link, as on the new-account form.
    if (error?.response?.status === 404) {
      clearOwnerInviteToken();
      onInvalid();
      return;
    }
    setMessage(detailToMessage(error?.response?.data?.detail) || fallback);
  };

  const sendCode = async () => {
    setMessage(null);
    setSendingCode(true);
    try {
      await api.post("/auth/owner-invite/email-code-existing", { token });
      setCodeSent(true);
      setCode("");
    } catch (error) {
      fail(error, tErr("generic"));
    } finally {
      setSendingCode(false);
    }
  };

  /** @param {import("react").FormEvent} e */
  const submit = async (e) => {
    e.preventDefault();
    if (!proofReady) {
      document.getElementById("owner-invite-existing-code")?.focus();
      return setMessage(t("code_required"));
    }
    if (!consented) return setMessage(tReg("validation.terms_required"));
    if (farmerRequired && !farmer)
      return setMessage(tReg("validation.farmer_required"));
    setMessage(null);
    setSubmitting(true);
    try {
      const res = await api.post("/auth/owner-invite/accept-existing", {
        token,
        ...(viaGoogle
          ? { google_id_token: googleCredential }
          : { code: code.trim() }),
        terms_accepted: consented,
        declaration_accepted: consented && (!farmerRequired || farmer),
        ...(farmerRequired && { farmer_declaration_accepted: farmer }),
      });
      clearOwnerInviteToken();
      // The accept retires every older session of this account (its
      // token_version is bumped), so the session it answers with is the only
      // one that still works. Store it before the refresh, as the new-account
      // form does.
      localStorage.setItem("token", res.data.access_token);
      await refreshUser();
      router.push("/producer/dashboard");
    } catch (error) {
      // A Google sign-in the server did not take (too old, another Google
      // account) drops back to the code step; its reason is shown as is. The
      // server's refusal is the same sentence as `owner_invite.code_required`
      // («צריך לבקש קוד אימות…»); any other refusal (the farmer line, a
      // schema error) keeps the sign-in, so she does not lose it for nothing.
      const detail = error?.response?.data?.detail;
      // MEH-1943: `code` once the backend sends `{code, message, params}`.
      if (viaGoogle && (detail?.code === "owner_invite_code_required" || detail === t("code_required")))
        onGoogleExpired?.();
      fail(error, t("submit_error"));
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={submit}
      noValidate
      data-testid="owner-invite-existing-form"
      className="space-y-4"
    >
      <p className="text-fg-muted" data-testid="owner-invite-existing-account">
        {t("existing.signed_in_as", { email: isolated })}{" "}
        {/* Signed in as the wrong account (a shared browser, an admin, an
            account that already has a business): signing out here drops back
            to the new-account form on the same page — the token stays in this
            tab's storage. */}
        <Pressable
          type="button"
          onClick={logout}
          data-testid="owner-invite-existing-sign-out"
          className="tap-area text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current"
        >
          {t("existing.sign_out")}
        </Pressable>
      </p>

      {!viaGoogle && (
        <div>
          <Button
            type="button"
            variant="secondary"
            size="md"
            onClick={sendCode}
            disabled={sendingCode}
            data-testid="owner-invite-existing-send-code"
            className="w-full"
          >
            {sendingCode
              ? t("sending_code")
              : t(codeSent ? "existing.resend" : "send_code")}
          </Button>
          {codeSent && (
            <p
              className="text-sm text-fg-muted mt-2"
              role="status"
              data-testid="owner-invite-existing-code-sent"
            >
              {t("existing.code_sent", { email: isolated })}
            </p>
          )}
        </div>
      )}

      {!viaGoogle && (
        <Input
          label={t("code_label")}
          id="owner-invite-existing-code"
          data-testid="owner-invite-existing-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          // 6-digit code; the server (OwnerInviteExistingAccept.code) takes up to 12 so a pasted spaced code still arrives.
          maxLength={SHARED.one_time_code_digits}
          dir="ltr"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          className="tracking-[0.3em]"
        />
      )}

      <OwnerInviteConsents
        consent={consented}
        onConsent={setConsented}
        farmerRequired={farmerRequired}
        farmer={farmer}
        onFarmer={setFarmer}
      />

      {message && (
        <InlineMessage data-testid="owner-invite-existing-error">
          {message}
        </InlineMessage>
      )}

      <Button
        type="submit"
        data-testid="owner-invite-existing-submit"
        disabled={submitting}
        variant="primary"
        size="lg"
        className="w-full"
      >
        {submitting ? t("submitting") : submitLabel}
      </Button>
    </form>
  );
}
