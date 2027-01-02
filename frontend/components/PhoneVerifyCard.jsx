// @ts-check
"use client";

import { useEffect, useRef, useState } from "react";
import { WhatsappLogo } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { useOptionalAuth } from "@/lib/auth-context";
import { detailToMessage } from "@/lib/errors";
import { showToast } from "@/lib/toast";
import Button from "@/components/ui/Button";
import { surfaceLook } from "@/components/ui/surface-look";
import InlineMessage from "@/components/ui/InlineMessage";
import SHARED from "@/lib/server-constants.json";
import OneTimeCodeInput, { CODE_DIGITS } from "@/components/ui/OneTimeCodeInput";
import Link from "@/components/ui/Link";
import { sameIlPhone } from "@/lib/order-sheet";
import { localMobile } from "@/lib/phone";
import { useLatestRef } from "@/lib/use-latest-ref";
import { uiNames } from "@/components/ui/UiNames";

/**
 * PhoneVerifyCard — producer-facing WhatsApp OTP flow.
 *
 * Wires the existing endpoints (POST /producers/me/verify-phone + /confirm)
 * to a dashboard card. A successful confirm sets `phone_verified`, which is
 * one of the five submit-gate requirements; the parent refreshes via
 * onVerified so the banner updates without a reload.
 *
 * Touches:  POST /producers/me/verify-phone, POST /producers/me/verify-phone/confirm.
 * Does NOT: own the status copy banner — that's dashboard/page.js.
 * History:  MEH-745 (origin). The confirm used to also advance the producer
 *           out of a `pending_whatsapp` status; that status was removed in
 *           MEH-2124 and the card's only mount is now DraftSubmitBanner's.
 */
// MEH-4370: shared with app/[locale]/claim/ClaimPhoneCode.jsx.
export const RESEND_COOLDOWN_SECONDS = 60;
export const OTP_LENGTH = CODE_DIGITS;
// MEH-2481: how long the server keeps the code; after that it is dead anyway.
const OTP_TTL_MS = SHARED.phone_code_minutes * 60 * 1000;
const SENT_AT_KEY = "mehamakor.otp_sent_at";
// MEH-3302: the user flow keeps its own clock — a code sent to a business
// number must not open the code box on the user's own card.
const USER_SENT_AT_KEY = "mehamakor.user_otp_sent_at";
// MEH-3868: where the business number is edited (lib/dashboard-edit-anchors.js
// registers #contact-channels). A page Sapir built and the owner claimed carries
// the number Sapir typed, so the card says which number gets the code.
const CHANGE_NUMBER_HREF = "/producer/dashboard/edit#contact-channels";

/** When the last code was sent in this tab, or 0. Storage may be absent or
 *  throw (private mode, cleared data) — then it is simply 0. */
function readOtpSentAt(key = SENT_AT_KEY) {
  try {
    // eslint-disable-next-line no-restricted-syntax -- hand-off state between two steps of one flow (login, claim, pending action); read when the step runs, never painted at load
    const raw = globalThis.sessionStorage?.getItem(key);
    const ts = raw ? Number(raw.split(":")[0]) : 0;
    return Number.isFinite(ts) && Date.now() - ts < OTP_TTL_MS ? ts : 0;
  } catch {
    // unreadable record: no code counted as sent
    return 0;
  }
}

/** The end of a number, enough to tell that it was changed since the send. The
 *  whole number is not kept in the browser. */
const tailOf = (phone) => (phone ? String(phone).replace(/\D/g, "").slice(-4) : "");

/** Which number the last code went to (its last digits), or "" when the card
 *  that sent it did not know the number. */
function readOtpSentTo(key) {
  try {
    // eslint-disable-next-line no-restricted-syntax -- the same hand-off record as readOtpSentAt, read when the step runs
    return globalThis.sessionStorage?.getItem(key)?.split(":")[1] ?? "";
  } catch {
    // unreadable record: no number known
    return "";
  }
}

/** Is a code for the shopper's own phone still waiting to be typed in this
 *  tab? For a caller that keeps the `user` card closed until it is asked for. */
export const isUserOtpPending = () => readOtpSentAt(USER_SENT_AT_KEY) > 0;

function rememberOtpSent(key, sentTo) {
  try {
    globalThis.sessionStorage?.setItem(key, sentTo ? `${Date.now()}:${sentTo}` : String(Date.now()));
  } catch {
    /* per-viewer convenience only — losing it costs one extra tap */
  }
}

function forgetOtpSent(key = SENT_AT_KEY) {
  try {
    globalThis.sessionStorage?.removeItem(key);
  } catch {
    // cannot remove: the record expires with OTP_TTL_MS
    /* same */
  }
}

/** The line to show in the card after a failed call. A rate limit (429) is a
 *  toast in the server's own words, so the card itself says nothing. */
function failureLine(err, t, keyByStatus) {
  const status = err.response?.status;
  if (status !== 429) return t(keyByStatus[status] ?? "error_generic");
  showToast.error(detailToMessage(err.response?.data?.detail) || t("error_rate_limited"));
  return "";
}

/** What the send button says. */
function sendCodeLabel(t, { cooldown, sending, codeSent }) {
  if (cooldown > 0) return t("resend_in", { seconds: cooldown });
  if (sending) return t("sending");
  // MEH-3567: once a code has gone out, the idle button says so — it used to
  // fall back to «שלחו קוד אימות» as if nothing had been sent.
  return codeSent ? t("resend_cta") : t("send_cta");
}

/** The business number: where the code will go or went, and a way to change it.
 *  @param {{ phone: string, codeSent: boolean, sentHere: boolean }} props
 *  `sentHere`: the code is known to have gone to this number. */
function BusinessNumber({ phone, codeSent, sentHere }) {
  const t = useTranslations("phone_verify");
  const tShort = useTranslations("choice_disclosure");
  return (
    <p data-testid="phone-verify-number" className="text-sm text-text mb-3">
      {/* One line says both that a code went out and where to. It is a live
          region from the start: one that appears together with its text is
          often not read out. */}
      <span role="status" data-testid={codeSent ? "phone-verify-code-sent" : undefined}>
        {codeSent && !sentHere ? t("code_sent") : (
          <>
            {t(codeSent ? "code_sent_to" : "sends_to")}{" "}
            <bdi dir="ltr" className="font-semibold whitespace-nowrap">{localMobile(phone) ?? phone}</bdi>
          </>
        )}
      </span>
      {" "}
      <Link
        href={CHANGE_NUMBER_HREF}
        data-testid="phone-verify-change"
        aria-label={t("change_number")}
        className="tap-area inline-block ms-1"
      >
        {tShort("change")}
      </Link>
    </p>
  );
}

/** The code field and its confirm button, once a code has gone out.
 *  @param {{ code: string, onChange: (e: any) => void, onConfirm: () => void, confirming: boolean }} props */
function CodeBox({ code, onChange, onConfirm, confirming }) {
  const t = useTranslations("phone_verify");
  return (
    <div className="mt-4">
      <label htmlFor="otp-code" className="block text-xs font-medium text-text mb-1">
        {t("code_label")}
      </label>
      <div className="flex flex-col gap-3 sm:max-w-xs">
        <OneTimeCodeInput
          id="otp-code"
          value={code}
          onChange={onChange}
          placeholder={t("code_placeholder")}
          // MEH-2937: the wide tracking is for the six digits, not for the
          // Hebrew placeholder.
          className="text-center tracking-[0.3em] placeholder:tracking-normal"
        />
        <Button
          type="button"
          onClick={onConfirm}
          disabled={confirming}
          variant="primary"
          className="w-full"
        >
          {confirming ? t("confirming") : t("confirm_cta")}
        </Button>
      </div>
    </div>
  );
}

const CARD_TEST_ID = { reverify: "phone-reverify-card", user: "user-phone-verify-card" };

/** The card's title and the line under it.
 *  @param {{ variant: string, title?: string, description?: string, bare: boolean, codeSent: boolean }} props */
function CardHeading({ variant, title, description, bare, codeSent }) {
  const t = useTranslations("phone_verify");
  if (variant === "inline") return null;
  const reverify = variant === "reverify";
  const userFlow = variant === "user";
  const ownTitle = reverify ? t("reverify_title") : t("title");
  return (
    <>
      {!bare && (
        <p className={`font-semibold text-text flex items-center gap-1.5 ${reverify ? "mb-3" : "mb-1"}`}>
          <WhatsappLogo size={18} className="text-primary" aria-hidden="true" />
          {userFlow ? title : ownTitle}
        </p>
      )}
      {/* MEH-2926: «נשלח קוד» only once a code has actually gone out. Before
          the tap the line says what the tap will do. */}
      {!reverify && !(codeSent && !userFlow) && (
        <p className={`${bare ? "text-sm" : "text-xs"} text-fg-muted mb-3`}>{userFlow ? description : uiNames(t("description"))}</p>
      )}
    </>
  );
}

/** One solid button at a time: «שלחו קוד אימות» before a code went out,
 *  «אמתו» after it, with the resend as a quiet text button under the box.
 *  While she waits, the same place holds a line to read, not a dimmed button.
 *  Focus is in the code box by then, and the line is not a live region.
 *  @param {{ cooldown: number, sending: boolean, codeSent: boolean, onSend: () => void, secondary?: boolean }} props */
function SendSlot({ cooldown, sending, codeSent, onSend, secondary = false }) {
  const t = useTranslations("phone_verify");
  if (codeSent && cooldown > 0) {
    return (
      <p
        data-testid="phone-verify-send"
        className="mt-2 flex min-h-touch w-full items-center justify-center border border-transparent text-sm font-medium text-fg-muted sm:max-w-xs"
      >
        {sendCodeLabel(t, { cooldown, sending, codeSent })}
      </p>
    );
  }
  return (
    <Button
      data-testid="phone-verify-send"
      onClick={onSend}
      disabled={sending}
      // secondary: another step of the checklist holds the one filled button.
      variant={codeSent ? "text" : secondary ? "outlined" : "primary"}
      size={codeSent ? "sm" : "md"}
      className={codeSent ? "mt-2 !px-0 w-full sm:max-w-xs" : "w-full sm:w-auto"}
    >
      {sendCodeLabel(t, { cooldown, sending, codeSent })}
    </Button>
  );
}

/** True while an owner whose own account already holds this number, verified,
 *  has it confirmed for the business too, with no code and no tap (MEH-4467).
 *  The server checks again. False when there is nothing to confirm, or when it
 *  did not work: then the card asks as usual.
 *  @param {{ enabled: boolean, phone: string | null, base: string, onAnswer: (res: any) => void }} props */
function useAccountProof({ enabled, phone, base, onAnswer }) {
  const me = useOptionalAuth()?.user;
  const holds = Boolean(enabled && phone && me?.phone_verified && sameIlPhone(phone, me.phone));
  const [askFor, setAskFor] = useState("");
  const askedFor = useRef("");
  const answer = useLatestRef(onAnswer);
  useEffect(() => {
    if (!holds || !phone || askedFor.current === phone) return;
    askedFor.current = phone;
    api
      .post(base)
      .then((res) => {
        answer.current(res);
        if (!res?.data?.verified) setAskFor(phone);
      })
      // Not told to her: she asked for nothing yet, and the card she gets says what to do.
      .catch(() => setAskFor(phone));
  }, [holds, phone, base, answer]);
  return holds && askFor !== phone;
}

/**
 * @param {{ onVerified?: () => void, variant?: "submit" | "reverify" | "user" | "inline", title?: string, description?: string, phone?: string | null, bare?: boolean, secondary?: boolean }} props
 * `phone` (MEH-3868): the business number the code goes to. When given, the
 * card names it and links to where it is changed. Not passed under the phone
 * field itself, nor for the `user` flow.
 * `reverify` (grill B8): a live business whose number changed. Its own title,
 * no "before review" description, and the server's own success sentence
 * (the submit-flow toast talks about sending for review).
 * `user` (MEH-3302): a shopper's OWN phone, for WhatsApp alerts. Posts to
 * /users/me/verify-phone*, takes its title and description from the caller,
 * and shows no toast — the caller's paused notice disappears on success.
 * `bare`: the caller already draws the box and the title (the row on
 * «ההזמנות שלי»), so only the description and the controls are drawn.
 */
export default function PhoneVerifyCard({ onVerified, variant = "submit", title, description, phone = null, bare = false, secondary = false }) {
  const reverify = variant === "reverify";
  const userFlow = variant === "user";
  // MEH-3659: inside the draft checklist's WhatsApp row, which already names
  // the step — no box, no second title, no explainer; just the controls.
  const inline = variant === "inline";
  const base = userFlow ? "/users/me/verify-phone" : "/producers/me/verify-phone";
  const sentKey = userFlow ? USER_SENT_AT_KEY : SENT_AT_KEY;
  const t = useTranslations("phone_verify");
  const [anyCodeSent, setCodeSent] = useState(false);
  const [sentTo, setSentTo] = useState("");
  const [code, setCode] = useState("");
  const [sending, setSending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const [secondsLeft, setCooldown] = useState(0);
  // A code that went to a number she has since changed is dead on the server,
  // so the card starts over instead of saying a code is on its way to the new one.
  const numberChanged = Boolean(phone && sentTo && sentTo !== tailOf(phone));
  const codeSent = anyCodeSent && !numberChanged;
  const cooldown = numberChanged ? 0 : secondsLeft;
  const sentToThisNumber = codeSent && Boolean(sentTo);
  // MEH-3126: the last code sent on its own at 6 digits. A wrong code is not
  // re-sent until it changes, so a failed auto-verify can't loop or burn the
  // rate limit; the confirm button still sends it on purpose.
  const lastAutoRef = useRef("");

  // MEH-2481: a reload used to hide the code box, so the seller asked for a
  // NEW code — which invalidated the one already on her phone (measured on
  // staging, 28/10). If a code went out from this tab less than 10 minutes
  // ago, open on the code box with whatever cooldown is left.
  useEffect(() => {
    const sentAt = readOtpSentAt(sentKey);
    if (!sentAt) return;
    setCodeSent(true);
    setSentTo(readOtpSentTo(sentKey));
    const elapsed = Math.floor((Date.now() - sentAt) / 1000);
    setCooldown(Math.max(0, RESEND_COOLDOWN_SECONDS - elapsed));
  }, [sentKey]);

  useEffect(() => {
    if (secondsLeft <= 0) return undefined;
    const id = setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [secondsLeft]);

  // After a send she should be in the code box, not on a greyed-out button.
  const focusCodeRef = useRef(false);
  useEffect(() => {
    if (!codeSent || sending || !focusCodeRef.current) return;
    focusCodeRef.current = false;
    document.getElementById("otp-code")?.focus();
  }, [codeSent, sending]);

  const finish = (res) => {
    forgetOtpSent(sentKey);
    if (!userFlow) {
      showToast.success(reverify && res?.data?.detail ? res.data.detail : t("success"));
    }
    onVerified?.();
  };

  const codeWentOut = () => {
    lastAutoRef.current = ""; // a new code: anything typed may auto-send again
    setCode(""); // the old code is dead, and a full box would not take the new one
    setCodeSent(true);
    setSentTo(tailOf(phone));
    setCooldown(RESEND_COOLDOWN_SECONDS);
    rememberOtpSent(sentKey, tailOf(phone));
  };

  const provingByAccount = useAccountProof({
    enabled: !userFlow,
    phone,
    base,
    onAnswer: (res) => {
      if (!res?.data?.verified) return codeWentOut();
      forgetOtpSent(sentKey);
      onVerified?.();
    },
  });

  const handleSend = async () => {
    if (sending || cooldown > 0) return;
    setSending(true);
    setError("");
    try {
      const res = await api.post(base);
      // Already proved, on her account say: no code went out, so none is asked.
      if (res?.data?.verified) {
        finish(res);
        return;
      }
      focusCodeRef.current = true;
      codeWentOut();
    } catch (err) {
      // MEH-2122 B: 503 is the WhatsApp send itself failing — say so, not "something".
      setError(failureLine(err, t, { 400: "error_no_phone", 503: "error_send_failed" }));
    } finally {
      setSending(false);
    }
  };

  const handleConfirm = async (value = code) => {
    if (confirming) return;
    if (value.length !== OTP_LENGTH) {
      setError(t("code_missing"));
      document.getElementById("otp-code")?.focus();
      return;
    }
    setConfirming(true);
    setError("");
    try {
      finish(await api.post(`${base}/confirm`, { code: value }));
    } catch (err) {
      const sc = err.response?.status;
      setError(failureLine(err, t, { 400: "error_invalid" }));
      // MEH-3126: a server/network failure says nothing about the code, so
      // retyping it may auto-send again. A wrong code (400) or a rate limit
      // (429) stays blocked until it changes; the button still sends.
      if (sc !== 400 && sc !== 429) lastAutoRef.current = "";
    } finally {
      setConfirming(false);
    }
  };

  // MEH-3126: typing or pasting the 6th digit verifies on its own (no tap).
  const handleCodeChange = (next) => {
    setCode(next);
    setError("");
    if (next.length === OTP_LENGTH && next !== lastAutoRef.current && !confirming) {
      lastAutoRef.current = next;
      handleConfirm(next);
    }
  };

  if (provingByAccount) return null;

  return (
    <div
      data-testid={CARD_TEST_ID[variant]}
      className={inline || bare ? "" : `${surfaceLook("white", "row", "green")} mt-3 p-4`}
    >
      <CardHeading variant={variant} title={title} description={description} bare={bare} codeSent={codeSent} />
      {codeSent && !userFlow && !phone && (
        <p role="status" data-testid="phone-verify-code-sent" className="text-xs text-text mb-3">
          {t("code_sent")}
        </p>
      )}

      {phone && !userFlow && <BusinessNumber phone={phone} codeSent={codeSent} sentHere={sentToThisNumber} />}

      {codeSent && (
        <CodeBox code={code} onChange={handleCodeChange} onConfirm={() => handleConfirm()} confirming={confirming} />
      )}

      {error && (
        <InlineMessage size="xs" className="font-medium mt-3">
          {uiNames(error)}
        </InlineMessage>
      )}

      {/* One slot: the send button, or the wait before a new code. */}
      <SendSlot cooldown={cooldown} sending={sending} codeSent={codeSent} onSend={handleSend} secondary={secondary} />
    </div>
  );
}
