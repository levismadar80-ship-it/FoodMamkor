// @ts-check
"use client";

import { useEffect, useRef, useState } from "react";
import { BellRinging, X } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";

import api from "@/lib/api";
import { refusalText } from "@/lib/errors";
import { humanCheck, robotRefusal, startHumanCheck } from "@/lib/human-check";
import { useOptionalAuth } from "@/lib/auth-context";
import { useAccountPrefillValue } from "@/lib/use-account-prefill";
import { JoinDeliveryWaitlistProducersProducerIdDeliveryWaitlistPostResponse as WaitlistOut } from "@/lib/generated/api.zod";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import EmailTypoHint from "@/components/EmailTypoHint";
import Checkbox from "@/components/ui/Checkbox";
import Pressable from "@/components/ui/Pressable";
import IconButton from "@/components/ui/IconButton";
import { useCityLabel } from "@/lib/place-names-context";
import { uiNames } from "@/components/ui/UiNames";

/**
 * Module:   DeliveryWaitlistForm
 * Purpose:  «תודיעו לי כשתגיעו ל{עיר}» — the Oddbox-style no-account waitlist
 *           under the delivery checker's negative verdict. Email + the city the
 *           verdict is about; the business's later "add city" mails her once.
 * Touches:  POST /api/producers/{id}/delivery-waitlist (201 added / 200 exists
 *           — both land on the same calm "נודיע לך" line). MEH-2674: the
 *           optional «אשמח לארח נקודת מסירה ב{עיר}» box sends
 *           `wants_to_host`; the response's `host_confirm` picks ONE extra
 *           line under the confirmation — sent / already_sent /
 *           limit_reached — and `confirmed` adds none (she is already a
 *           host; the calm line is the whole truth). Nothing is shared
 *           with the business until she clicks the mailed link.
 * Does NOT: decide the city or whether it is covered — both are the caller's
 *           (DeliveryChecker's "no" branch is the ONLY mount), exactly like
 *           CoverageRequestCta beside it. Does not touch favorites/WhatsApp:
 *           a signed-in visitor gets a one-line pointer to the existing
 *           favorite-alert panel, which already owns that opt-in.
 * Related:  backend/app/services/delivery_waitlist.py (the email + trigger);
 *           frontend/components/CoverageRequestCta.jsx (the WhatsApp sibling).
 * History:  MEH-2618 (creation). Plan: claude.ai/artifact/2W4LNWVVxUDBSu8gMQQWsW.
 *           MEH-2674 (host checkbox; server side MEH-2673, PR #3999).
 *           MEH-3044 (× closes the open form back to the chip).
 */

// host_confirm values that add a line under «נודיע לך». `confirmed` is
// deliberately absent: a host who ticks again gets no second message.
const HOST_LINES = {
  sent: "host_sent",
  already_sent: "host_already_sent",
  limit_reached: "host_limit_reached",
};

// idle → open → (busy) → done; error keeps the form open with a message.
export default function DeliveryWaitlistForm({ producer = null, city = "", describedBy = undefined }) {
  const t = useTranslations("group_buys.delivery.waitlist");
  const cityLabel = useCityLabel();
  const auth = useOptionalAuth();
  const user = auth?.user ?? null;
  const value = (city || "").trim();

  const [phase, setPhase] = useState("idle");
  // Prefilled for a signed-in visitor — she can still change it.
  const [email, setEmail] = useState(user?.email ?? "");
  // MEH-3112: also when the account loads after the form is on screen.
  useAccountPrefillValue(setEmail, "email");
  const [wantsToHost, setWantsToHost] = useState(false);
  // MEH-2674: the server's word on the confirmation mail (null = box unticked
  // or an older backend that does not answer host_confirm).
  const [hostConfirm, setHostConfirm] = useState(null);
  const [error, setError] = useState("");
  // MEH-3044: × closes the open form back to the chip; focus returns to it.
  const tCommon = useTranslations("common.aria");
  const ctaRef = useRef(null);
  // Set by ×; read once the chip is back on screen (a ref, not state, so the
  // effect does not set state to clear it — react-hooks/set-state-in-effect).
  const refocusRef = useRef(false);
  useEffect(() => {
    if (refocusRef.current && phase === "idle") {
      refocusRef.current = false;
      ctaRef.current?.focus();
    }
  }, [phase]);

  if (!producer?.id || !value) return null;

  const inputId = `delivery-waitlist-email-${producer.id}`;
  const hostId = `delivery-waitlist-host-${producer.id}`;

  async function submit(e) {
    e.preventDefault();
    const host = e.currentTarget;
    setError("");
    setPhase("busy");
    try {
      const body = { email: email.trim(), city: value };
      // Only sent when ticked: an unticked box must never read as a
      // withdrawal on a repeat signup (the backend ignores false anyway).
      if (wantsToHost) body.wants_to_host = true;
      const r = await api.post(
        `/producers/${producer.id}/delivery-waitlist`,
        body,
        ...(await humanCheck("delivery_waitlist", host)),
      );
      // Rule 19: the extra line is picked from a validated payload; a shape
      // we do not recognise falls back to the calm line alone.
      const parsed = WaitlistOut.safeParse(r.data);
      setHostConfirm(parsed.success ? (parsed.data.host_confirm ?? null) : null);
      setPhase("done");
    } catch (err) {
      setError(refusalText(err) || robotRefusal(err) || t("error"));
      setPhase("open");
    }
  }

  if (phase === "done") {
    return (
      <div className="basis-full" data-testid="delivery-waitlist" data-phase="done">
        <p
          className="flex items-center gap-2 text-sm font-medium text-primary"
          data-testid="delivery-waitlist-done"
          role="status"
        >
          <BellRinging
            size={16}
            weight="fill"
            className="flex-shrink-0"
            aria-hidden="true"
          />
          {t("done", { city: cityLabel(value) })}
        </p>
        {HOST_LINES[hostConfirm] && (
          <p
            className="mt-1 text-sm text-text"
            data-testid="delivery-waitlist-host-status"
            data-host-confirm={hostConfirm}
          >
            {t(HOST_LINES[hostConfirm])}
          </p>
        )}
        {/* MEH-2618 chunk 2c: WhatsApp lives in the favorite-alert panel
            (AlertPrefsPanel — whatsapp_opt_in + notify_delivery_area), so a
            signed-in visitor is pointed there instead of a second opt-in. */}
        {user && (
          <p
            className="mt-1 text-sm text-fg-muted"
            data-testid="delivery-waitlist-whatsapp-hint"
          >
            {t("whatsapp_hint")}
          </p>
        )}
      </div>
    );
  }

  if (phase === "idle") {
    return (
      <p data-testid="delivery-waitlist" data-phase="idle">
        <Pressable
          ref={ctaRef}
          type="button"
          onClick={() => setPhase("open")}
          data-testid="delivery-waitlist-cta"
          aria-describedby={describedBy}
          className="inline-flex w-full items-center justify-center gap-1.5 min-h-touch sm:w-auto rounded-full border border-transparent quiet-fill px-3 text-sm font-medium text-text transition focus-visible:ring-2 focus-visible:ring-primary"
        >
          <BellRinging
            size={16}
            weight="regular"
            className="flex-shrink-0"
            aria-hidden="true"
          />
          {t("cta")}
        </Pressable>
      </p>
    );
  }

  const busy = phase === "busy";
  return (
    <form
      onSubmit={submit}
      onChange={() => startHumanCheck("delivery_waitlist")}
      className="basis-full"
      data-testid="delivery-waitlist"
      data-phase={phase}
    >
      {/* MEH-3044: the open form had no way back (Sapir 13/11). × at the
          inline END of the label row (rtl.md, MEH-2038), 44px target. */}
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={inputId}
          className="block text-sm font-medium text-text"
        >
          {t("email_label")}
        </label>
        <IconButton
          type="button"
          onClick={() => {
            setError("");
            refocusRef.current = true;
            setPhase("idle");
          }}
          disabled={phase === "busy"}
          label={tCommon("close")}
          data-testid="delivery-waitlist-close"
          className="shrink-0 w-11 h-11 flex items-center justify-center rounded-full text-fg-muted hover:bg-green-50 focus-visible:ring-2 focus-visible:ring-primary"
        >
          <X size={18} aria-hidden="true" />
        </IconButton>
      </div>
      {/* MEH-3123: the typo hint sits under the FIELD. */}
      <div className="flex flex-col gap-1">
        <input
          id={inputId}
          type="email"
          required
          autoComplete="email"
          inputMode="email"
          value={email}
          onFocus={() => startHumanCheck("delivery_waitlist")}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={t("email_placeholder")}
          data-testid="delivery-waitlist-email"
          /* MEH-976 pattern: plaintext bidi so a Hebrew placeholder reads RTL
             and the typed Latin address LTR, without flipping the field. */
          className="w-full min-h-touch rounded-full border border-control bg-surface px-4 text-sm [unicode-bidi:plaintext] focus:border-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        />
        <EmailTypoHint fieldId={inputId} value={email} onAccept={setEmail} className="ps-4" />
      </div>
      {/* MEH-2674: opt-in to host a pickup point in this city. Unticked by
          default; the hint under it says the mail-confirmation step out loud
          so nobody thinks the box alone hands her email to the business.
          Above the button (24/12/2026): under it people sent before seeing it. */}
      <Checkbox
        className="mt-2 flex items-start gap-2 text-sm text-text"
        boxClassName="mt-0.5"
        id={hostId}
        checked={wantsToHost}
        onChange={(e) => setWantsToHost(e.target.checked)}
        data-testid="delivery-waitlist-host"
      >
        <span>
          {t("host_label", { city: cityLabel(value) })}
          <span
            className="block text-xs text-fg-muted"
            data-testid="delivery-waitlist-host-hint"
          >
            {t("host_hint")}
          </span>
        </span>
      </Checkbox>
      <Button
        type="submit"
        disabled={busy}
        data-testid="delivery-waitlist-submit"
        variant="primary" size="sm" className="mt-3"
      >
        {busy ? t("sending") : t("submit")}
      </Button>
      {error && (
        <InlineMessage className="mt-1" data-testid="delivery-waitlist-error">
          {uiNames(error)}
        </InlineMessage>
      )}
    </form>
  );
}
