// @ts-check
/**
 * Module:   ClaimPhoneCode
 * Purpose:  The WhatsApp-code step of a claim opened from a /v/ preview link
 *           (MEH-4370, Sapir 06/12/2026, «כמו גוגל ו-Yelp»): the code goes to
 *           the phone already on the draft, so a forwarded link alone cannot
 *           take the page. The parent form sends the typed code with the claim.
 * Touches:  POST /producer-claim/phone-code {token}
 *           (backend/app/routers/producer_claim.py send_claim_phone_code).
 * Does NOT: confirm the code on its own (the claim POST spends it, under the
 *           producer lock), or show the whole number (`hint` is its last three
 *           digits).
 * Related:  components/PhoneVerifyCard.jsx — the dashboard's own code card.
 *           Its button and field strings (`phone_verify.*`) are reused here;
 *           the card itself is not, because it confirms on a route of its own
 *           and needs a signed-in owner.
 * History:  MEH-4370 (creation).
 */
"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import api from "@/lib/api";
import { env } from "@/lib/env";
import { getWhatsAppChatHref } from "@/lib/utils";
import { errorMessage, isUnverifiedEmailError } from "@/lib/errors";
import { OTP_LENGTH, RESEND_COOLDOWN_SECONDS } from "@/components/PhoneVerifyCard";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import OneTimeCodeInput from "@/components/ui/OneTimeCodeInput";
import UiLink from "@/components/ui/Link";
import { uiNames } from "@/components/ui/UiNames";

// REUSES: components/PhoneVerifyCard.jsx — its timing constants and its
// `phone_verify.*` strings.

/**
 * `onUnverified`: the account's email is not verified yet (403) — the parent
 * shows the same resend notice the claim button does.
 * `onSent`: a new code is on its way, so the parent drops the refused one with
 * its error: a full box would not take the new digits.
 * @param {{ token: string, hint: string | null, code: string, codeRefused?: boolean, onCode: (code: string) => void, onSent: () => void, onUnverified: () => void }} props
 */
export default function ClaimPhoneCode({ token, hint, code, codeRefused = false, onCode, onSent, onUnverified }) {
  const t = useTranslations("claim.phone");
  const tPhone = useTranslations("phone_verify");
  const tClaim = useTranslations("claim");
  const tApi = useTranslations("error.api");
  const tErr = useTranslations("error");
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const id = setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [cooldown]);

  if (!hint) {
    return (
      <div data-testid="claim-phone-none" className="space-y-2">
        <p className="text-sm text-text">{tApi("claim_no_phone")}</p>
        <ContactUs label={tClaim("invalid.contact")} />
      </div>
    );
  }

  const send = async () => {
    if (sending || cooldown > 0) return;
    setSending(true);
    setError("");
    try {
      await api.post("/producer-claim/phone-code", { token });
      setSent(true);
      onSent();
      setCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (err) {
      setError(sendErrorText(err, { tPhone, resolve: (e) => errorMessage(e, tErr), onUnverified }));
    } finally {
      setSending(false);
    }
  };

  return (
    <div data-testid="claim-phone" className="space-y-3">
      <p className="text-sm text-text">
        {t.rich("intro", { hint, num: (chunks) => <bdi dir="ltr">{chunks}</bdi> })}
      </p>
      {cooldown > 0 ? (
        <p data-testid="claim-phone-send" className="flex min-h-touch items-center text-sm font-medium text-fg-muted">
          {tPhone("resend_in", { seconds: cooldown })}
        </p>
      ) : (
        <Button
          type="button"
          onClick={send}
          loading={sending}
          loadingText={tPhone("sending")}
          data-testid="claim-phone-send"
          variant="outlined"
          size="sm"
        >
          {tPhone(sent ? "resend_cta" : "send_cta")}
        </Button>
      )}
      <p className="text-xs text-fg-muted" data-testid="claim-phone-not-mine">
        {t("not_mine")}{" "}
        <ContactUs label={tClaim("invalid.contact")} />
      </p>
      {sent && (
        <div>
          <p role="status" data-testid="claim-phone-sent" className="text-xs text-text mb-2">
            {tPhone("code_sent")}
          </p>
          <label htmlFor="claim-phone-code" className="block text-xs font-medium text-text mb-1">
            {tPhone("code_label")}
          </label>
          <OneTimeCodeInput
            inline
            size="sm"
            id="claim-phone-code"
            data-testid="claim-phone-code"
            value={code}
            invalid={codeRefused}
            onChange={onCode}
            placeholder={tPhone("code_placeholder")}
            className="w-40 text-center tracking-[0.3em] placeholder:tracking-normal"
          />
        </div>
      )}
      {error && (
        <InlineMessage size="xs" className="font-medium" data-testid="claim-phone-error">
          {uiNames(error)}
        </InlineMessage>
      )}
    </div>
  );
}

const SEND_FAILED = 503;

/**
 * The line under the send button after a failed send. 403 unverified email →
 * the parent's notice, no line. 404/409 (link dead or already claimed) and the
 * daily cap (409) → the server's own words, via error.api when it has a code.
 * @param {any} err
 * @param {{ tPhone: (key: string) => string, resolve: (err: any) => string, onUnverified: () => void }} deps
 */
function sendErrorText(err, { tPhone, resolve, onUnverified }) {
  if (isUnverifiedEmailError(err)) {
    onUnverified();
    return "";
  }
  if (err?.response?.status === SEND_FAILED) return tPhone("error_send_failed");
  return resolve(err);
}

const LINK_LOOK =
  "text-primary font-medium underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current";

/**
 * «צרו קשר» opens a WhatsApp chat with Mehamakor's support number, so the
 * business can type to Sapir at once (Sapir 06/12/2026). Without the number
 * configured it falls back to the contact page.
 * REUSES: components/SupportContactSheet.jsx — the same number and helper.
 * @param {{ label: import("react").ReactNode, testid?: string }} props
 */
export function ContactUs({ label, testid = "claim-phone-contact" }) {
  const support = env.NEXT_PUBLIC_SUPPORT_PHONE;
  if (!support) {
    return (
      <Link href="/contact?topic=business" className={LINK_LOOK} data-testid={testid}>
        {label}
      </Link>
    );
  }
  return (
    <UiLink
      href={getWhatsAppChatHref(support)}
      target="_blank"
      rel="noopener noreferrer"
      className={LINK_LOOK}
      data-testid={testid}
    >
      {label}
    </UiLink>
  );
}

export { OTP_LENGTH as CLAIM_PHONE_CODE_LENGTH };
