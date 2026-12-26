// @ts-check
"use client";

/**
 * Module:   PaymentInfoEditor
 * Purpose:  «איך משלמים לעסק?» — the owner picks how customers pay (five tiles
 *           with icons + a «בחירת הכל» switch), when they pay (one of three,
 *           clearable), and one optional line. Saves producers.payment_info.
 * Does NOT: render the public answer — that is the «איך משלמים?» chip on the
 *           business page (MEH-3035 chunk 3). Does not take or process money:
 *           the site only says how the business itself takes payment.
 * Related:  lib/payment-info.js (lists + serializer), OrderWindowEditor.jsx
 *           (the save / dirty / revert pattern this follows),
 *           backend/app/routers/producer_me.py (PUT /producers/me).
 * History:  MEH-3035 chunk 2 (design v3 option א, Sapir 13/11) · MEH-3895
 *           (the prepay link, shown only while «מראש» or «מקדמה» is picked).
 */

import { useState, useEffect, useMemo } from "react";
import { useSeededDraft } from "@/lib/use-seeded-state";
import { useSeen } from "@/lib/use-seen";
import { useTranslations } from "next-intl";
import {
  DeviceMobile,
  Bank,
  Money,
  CreditCard,
  Check,
  CheckCircle,
  Warning,
} from "@phosphor-icons/react";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import {
  PAYMENT_METHODS,
  PAYMENT_TIMINGS,
  PAYMENT_NOTE_MAX,
  PAYMENT_LINK_MAX,
  PREPAY_TIMINGS,
  paymentStateFrom,
  serializePaymentInfo,
} from "@/lib/payment-info";
import Switch from "@/components/ui/Switch";
import Input from "@/components/ui/Input";
import Pressable from "@/components/ui/Pressable";

// Icons appear only here, in the picker (option א) — the public page uses one
// Wallet icon for the whole answer. Bit and PayBox share the phone glyph: no
// brand marks (no logos of third parties in product UI).
const METHOD_ICON = {
  bit: DeviceMobile,
  paybox: DeviceMobile,
  bank_transfer: Bank,
  cash: Money,
  credit_card: CreditCard,
};

function MethodTile({ method, on, label, onToggle }) {
  const Icon = METHOD_ICON[method];
  return (
    <Pressable
      type="button"
      aria-pressed={on}
      onClick={onToggle}
      data-testid={`payment-method-${method}`}
      className={`relative flex flex-col items-center justify-start gap-1.5 text-center min-h-[72px] rounded-lg px-2 py-3 text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
        on ? "bg-green-50 text-primary font-medium ring-2 ring-primary" : "bg-background-alt text-text hover:bg-green-50"
      }`}
    >
      {on && (
        <Check size={14} weight="bold" aria-hidden="true" className="absolute top-1.5 start-1.5" />
      )}
      <Icon size={24} weight={on ? "fill" : "regular"} aria-hidden="true" />
      <span className="leading-tight text-center">{label}</span>
    </Pressable>
  );
}

function SelectAllSwitch({ on, label, onToggle }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span id="payment-select-all-label" className="text-sm">{label}</span>
      <Switch
        checked={on}
        aria-labelledby="payment-select-all-label"
        onClick={onToggle}
        data-testid="payment-select-all"
      />
    </div>
  );
}

/**
 * @param {{
 *   profile: any,
 *   onSave: any,
 *   reportDirty?: (key: string, dirty: boolean) => void,
 *   saveUrl?: string,
 * }} props
 */
export default function PaymentInfoEditor({ profile, onSave, reportDirty = () => {}, saveUrl = "/producers/me" }) {
  const t = useTranslations("dashboard.producer.payment_info");
  const seed = profile?.payment_info ?? null;
  const seedPayload = useMemo(() => JSON.stringify(serializePaymentInfo(paymentStateFrom(seed))), [seed]);
  const seen = useSeen(profile, seedPayload); // MEH-3625

  // Re-seed only when the stored VALUE changes (another card's save), keyed on
  // the serialized payload — a refetch that hands back an equal object must
  // not clobber in-progress edits.
  // MEH-4467: nor can the answer to a save wipe what she typed while it was on its way.
  const [state, setState, markSent] = useSeededDraft(seedPayload, {
    make: () => paymentStateFrom(JSON.parse(seedPayload)),
    toKey: (s) => JSON.stringify({ ...s, methods: [...s.methods].sort() }),
  });
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(/** @type {string | false} */ (false));
  const [errorMsg, setErrorMsg] = useState(null);

  // MEH-3895: the link field follows the timing (progressive disclosure, as a
  // deposit amount does on Booking / Wix): on «באיסוף» it is hidden, and
  // serializePaymentInfo does not send it.
  const prepay = PREPAY_TIMINGS.includes(state.timing);
  const current = serializePaymentInfo(state);
  const dirty = JSON.stringify(current) !== seedPayload;
  const allOn = PAYMENT_METHODS.every((m) => state.methods.has(m));

  useEffect(() => {
    reportDirty("paymentInfo", dirty);
    return () => reportDirty("paymentInfo", false);
  }, [dirty, reportDirty]);

  const update = (patch) => {
    setState((s) => ({ ...s, ...patch }));
    setSaved(false);
    setErrorMsg(null);
  };

  const toggleMethod = (m) => {
    const next = new Set(state.methods);
    if (next.has(m)) next.delete(m);
    else next.add(m);
    update({ methods: next });
  };

  const toggleAll = () => update({ methods: new Set(allOn ? [] : PAYMENT_METHODS) });
  const toggleTiming = (k) => update({ timing: state.timing === k ? null : k });

  const revert = () => {
    setState(paymentStateFrom(seed));
    setSaved(false);
    setErrorMsg(null);
  };

  const handleSave = async () => {
    setSaving(true);
    setSaved(false);
    setErrorMsg(null);
    try {
      const payload = { payment_info: current };
      markSent(state);
      onSave(seen.saved(payload, await api.put(saveUrl, seen.add(payload))));
      // MEH-4467: «נשמר» is said about what was sent; an edit after it hides it.
      setSaved(JSON.stringify(current));
    } catch (err) {
      markSent(null);
      setErrorMsg(detailToMessage(err?.response?.data?.detail) || t("save_error"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <p className="text-xs text-fg-muted">{t("where")}</p>

      <fieldset className="[container:payment-methods/inline-size] space-y-3">
        <legend className="sr-only">{t("heading")}</legend>
        <SelectAllSwitch on={allOn} label={t("select_all")} onToggle={toggleAll} />
        <div className="grid grid-cols-3 sm:grid-cols-5 [@container_payment-methods_(max-width:12rem)]:grid-cols-1 gap-2">
          {PAYMENT_METHODS.map((m) => (
            <MethodTile
              key={m}
              method={m}
              on={state.methods.has(m)}
              label={t(`methods.${m}`)}
              onToggle={() => toggleMethod(m)}
            />
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="text-sm font-medium mb-2">{t("timing_heading")}</legend>
        <div className="flex flex-wrap gap-2">
          {PAYMENT_TIMINGS.map((k) => {
            const on = state.timing === k;
            return (
              <Pressable
                key={k}
                type="button"
                aria-pressed={on}
                onClick={() => toggleTiming(k)}
                data-testid={`payment-timing-${k}`}
                className={`min-h-touch rounded-full px-4 text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  on ? "bg-primary text-white font-medium" : "bg-background-alt text-text hover:bg-green-50"
                }`}
              >
                {t(`timings.${k}`)}
              </Pressable>
            );
          })}
        </div>
      </fieldset>

      {prepay && (
        <div>
          <label htmlFor="payment-link" className="block text-sm font-medium mb-1.5">
            {t("link_label")}
          </label>
          <Input inline size="sm"
            id="payment-link"
            type="url"
            dir="ltr"
            inputMode="url"
            value={state.link}
            maxLength={PAYMENT_LINK_MAX}
            onChange={(e) => update({ link: e.target.value })}
            placeholder="https://"
            aria-describedby="payment-link-help"
            data-testid="payment-link"
            className="w-full"
          />
          <p id="payment-link-help" className="mt-1 text-xs text-fg-muted">{t("link_help")}</p>
        </div>
      )}

      <div>
        <label htmlFor="payment-note" className="block text-sm font-medium mb-1.5">
          {t("note_label")}
        </label>
        <Input inline size="sm"
          id="payment-note"
          type="text"
          value={state.note}
          maxLength={PAYMENT_NOTE_MAX}
          onChange={(e) => update({ note: e.target.value })}
          placeholder={t("note_placeholder")}
          aria-describedby="payment-note-help"
          data-testid="payment-note"
          className="w-full text-ellipsis"
        />
        <p id="payment-note-help" className="mt-1 text-xs text-fg-muted">{t("note_help")}</p>
      </div>

      {errorMsg && (
        <InlineMessage size="xs" className="flex items-center gap-1.5">
          <Warning size={16} weight="fill" aria-hidden="true" className="shrink-0" />
          {errorMsg}
        </InlineMessage>
      )}

      <ActionRow>
        <Button
          onClick={handleSave}
          disabled={saving || !dirty}
          variant="primary"
          size="sm"
          data-testid="payment-info-save"
        >
          {saving ? t("saving") : t("save_cta")}
        </Button>
        {dirty && (
          <Button
            type="button"
            onClick={revert}
            busy={saving}
            data-testid="payment-info-revert"
            variant="outlined" size="sm"
          >
            {t("revert_cta")}
          </Button>
        )}
      </ActionRow>

      {saved === JSON.stringify(current) && !errorMsg && (
        <p className="flex items-center gap-1.5 text-xs text-primary" role="status" data-testid="payment-info-save-success">
          <CheckCircle size={16} weight="fill" aria-hidden="true" className="shrink-0" />
          {t("save_success")}
        </p>
      )}
    </div>
  );
}
