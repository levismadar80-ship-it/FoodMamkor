// @ts-check
"use client";

/**
 * Module:   OrderSettingsCard
 * Purpose:  The business's on-site ordering settings: on/off, auto-confirm
 *           with its per-slot cap, the customers' cancel cutoff, Shabbat and
 *           festivals, minimum order, slot length and how far ahead.
 * Touches:  PUT /producers/me/order-settings (the whole form, every field —
 *           the API refuses a partial body so an omitted field never clears).
 * Does NOT: show `alcohol_licensed` as editable (admin only), or the hand-over
 *           windows (OrderWindowsCard).
 * History:  MEH-3316 (creation; stage 4 of MEH-3216); MEH-3216 gaps (the
 *           per-slot cap is always shown and holds for manual confirm too);
 *           MEH-3216 «מספר עוסק או ח״פ» (needed to switch ordering on);
 *           MEH-3752 (a «?» on the five numbers; an order-setup draft fills
 *           them, never the on/off switches or the business ID)
 */

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { CaretDown } from "@phosphor-icons/react";
import { Link } from "@/i18n/navigation";

import FieldHelpLabel from "@/components/FieldHelpLabel";

import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Switch from "@/components/ui/Switch";
import { detailToMessage } from "@/lib/errors";
import { agorotFromInput, saveSettings, shekelsText } from "@/lib/product-orders";
import { applySettingsDraft } from "@/lib/order-setup-draft";

const SLOT_MINUTES = [30, 60, 120];
// MEH-4021: up to a week, the server's cap for both fields (PRODUCT_ORDER_MAX_*_HOURS = 168).
const HOUR_CHOICES = [0, 1, 2, 3, 6, 12, 24, 48, 72, 96, 120, 168];
const DEFAULT_CAP = 3;
// MEH-3216: «מספר עוסק או ח״פ» — 9 digits; 8 is a ת״ז-based number typed
// without its leading zero. The server applies the same rule.
const BUSINESS_ID_DIGITS = 9;
const BUSINESS_ID_INPUT_MAX = 20; // the server's limit: a pasted «51 234 567 8» is never cut short
const BUSINESS_ID_SHORT = 8;

/** What she typed → nine digits, null when blank, or NaN when it is not a number. */
export function businessIdFromInput(typed) {
  // Spaces, dashes of every kind and the direction marks a Hebrew paste carries.
  const digits = String(typed ?? "").replace(/[\s\-\u2010-\u2015\u200e\u200f\u202a-\u202e\u2066-\u2069\u200b\ufeff]/g, "");
  if (!digits) return null;
  if (!/^[0-9]+$/.test(digits) || digits.length < BUSINESS_ID_SHORT || digits.length > BUSINESS_ID_DIGITS) return Number.NaN;
  return digits.padStart(BUSINESS_ID_DIGITS, "0");
}

/** The choices, plus the stored value when it is not one of them. */
function withCurrent(choices, current) {
  return choices.includes(current) ? choices : [...choices, current].sort((a, b) => a - b);
}

/** @param {{ id: string, label: string, checked: boolean, onChange: (value: boolean) => void }} props */
function SwitchRow({ id, label, checked, onChange }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1">
      <span id={id} className="text-sm text-text">{label}</span>
      <Switch checked={checked} aria-labelledby={id} onClick={() => onChange(!checked)} data-testid={id} />
    </div>
  );
}

/** Settings → the form's string fields. */
function toForm(settings) {
  return {
    ...settings,
    cap: String(settings.auto_confirm_slot_cap ?? ""),
    minimum: (settings.min_order_agorot ?? null) === null ? "" : shekelsText(settings.min_order_agorot),
    businessId: settings.business_id_number ?? "",
  };
}

/** The form → the PUT body, or a message key when it cannot be sent. */
export function toBody(form) {
  const minimum = agorotFromInput(form.minimum);
  const cap = form.cap === "" ? null : Number(form.cap);
  if (Number.isNaN(minimum) || (cap !== null && !Number.isInteger(cap))) return { problem: "bad_amount" };
  if (form.auto_confirm && !(cap && cap >= 1)) return { problem: "cap_required" };
  const businessId = businessIdFromInput(form.businessId);
  if (Number.isNaN(businessId)) return { problem: "business_id_format" };
  if (form.enabled && !businessId) return { problem: "business_id_required" };
  return {
    body: {
      enabled: form.enabled,
      auto_confirm: form.auto_confirm,
      auto_confirm_slot_cap: cap !== null && cap >= 1 ? cap : null,
      cancel_cutoff_hours: form.cancel_cutoff_hours,
      shabbat_observant: form.shabbat_observant,
      min_order_agorot: minimum,
      slot_minutes: form.slot_minutes,
      lead_time_hours: form.lead_time_hours,
      business_id_number: businessId,
    },
  };
}

/**
 * A label with its «?» (MEH-3752), over the control the caller renders.
 * @param {{ id: string, field: string, label: string, children: import("react").ReactNode }} props
 */
function Helped({ id, field, label, children }) {
  const tHelp = useTranslations("dashboard.producer.orders.help");
  return (
    <div>
      <FieldHelpLabel htmlFor={id} label={label} help={tHelp(field)} testId={`order-help-${field}`} />
      {children}
    </div>
  );
}

/** @param {{ form: any, set: (key: string, value: any) => void }} props */
function TimingFields({ form, set }) {
  const t = useTranslations("dashboard.producer.orders.settings");
  const uid = useId();
  const number = (/** @type {any} */ e) => Number(e.target.value);
  return (
    <div className="grid gap-3 sm:grid-cols-3 sm:items-end">
      <Helped id={`${uid}cutoff`} field="cancel_cutoff_hours" label={t("cutoff_label")}>
        <Select id={`${uid}cutoff`} value={form.cancel_cutoff_hours} onChange={(e) => set("cancel_cutoff_hours", number(e))}>
          {withCurrent(HOUR_CHOICES, form.cancel_cutoff_hours).map((hours) => (
            <option key={hours} value={hours}>{t("cutoff", { hours })}</option>
          ))}
        </Select>
      </Helped>
      <Helped id={`${uid}slot`} field="slot_minutes" label={t("slot_minutes")}>
        <Select id={`${uid}slot`} value={form.slot_minutes} onChange={(e) => set("slot_minutes", number(e))}>
          {SLOT_MINUTES.map((minutes) => (
            <option key={minutes} value={minutes}>{t(`slot_${minutes}`)}</option>
          ))}
        </Select>
      </Helped>
      <Helped id={`${uid}lead`} field="lead_time_hours" label={t("lead_time")}>
        <Select id={`${uid}lead`} value={form.lead_time_hours} onChange={(e) => set("lead_time_hours", number(e))}>
          {withCurrent(HOUR_CHOICES, form.lead_time_hours).map((hours) => (
            <option key={hours} value={hours}>{t("lead_hours", { hours })}</option>
          ))}
        </Select>
      </Helped>
    </div>
  );
}

/**
 * @param {{ settings: any, onSaved: (settings: any) => void, collapsed?: boolean, draft?: Record<string, unknown> | null }} props
 *   collapsed: start closed — the page closes it once ordering is set up,
 *   so the tab opens on the orders and the one-time settings wait a tap away.
 *   draft: an order-setup draft (MEH-3752); each new one fills the numbers,
 *   and she saves with the usual button.
 */
export default function OrderSettingsCard({ settings, onSaved, collapsed = false, draft = null }) {
  const t = useTranslations("dashboard.producer.orders.settings");
  const tActions = useTranslations("dashboard.producer.orders.actions");
  const uid = useId();
  const [form, setForm] = useState(() => toForm(settings));
  const [state, setState] = useState(/** @type {{ busy?: boolean, error?: string|null, saved?: boolean }} */ ({}));
  // A new draft fills the form while rendering (React's "adjust state on a
  // prop change"), once per draft.
  const [applied, setApplied] = useState(/** @type {any} */ (null));
  if (draft && draft !== applied) {
    setApplied(draft);
    setForm((old) => applySettingsDraft(old, draft));
    setState({});
  }
  const set = (/** @type {string} */ key, /** @type {any} */ value) => setForm((old) => ({ ...old, [key]: value }));

  const save = async () => {
    const { body, problem } = toBody(form);
    if (problem) return setState({ error: t(problem) });
    setState({ busy: true });
    try {
      onSaved(await saveSettings(body));
      return setState({ saved: true });
    } catch (err) {
      return setState({ error: detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || tActions("failed") });
    }
  };

  return (
    <details
      open={!collapsed}
      className="group rounded-lg border border-border bg-surface p-4 space-y-3"
      id="order-settings"
      data-testid="order-settings"
    >
      <summary className="flex items-center justify-between gap-3 cursor-pointer list-none min-h-touch focus-ring rounded-sm [&::-webkit-details-marker]:hidden">
        <h2 className="font-bold text-lg text-text">{t("title")}</h2>
        <CaretDown size={18} aria-hidden="true" className="text-fg-muted transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <p className="text-sm text-fg-muted">{t("lead")}</p>
      {/* MEH-3216: what ordering costs, said where it is switched on (copy
          approved by Sapir 19/11). The rate lives in the terms, not here. */}
      <p className="text-sm text-fg-muted" data-testid="orders-commission">
        {t.rich("commission", {
          link: (chunks) => (
            <Link href="/terms#pricing" className="text-primary underline underline-offset-4">
              {chunks}
            </Link>
          ),
        })}
      </p>
      <SwitchRow id="orders-enabled" label={t("enabled")} checked={form.enabled} onChange={(on) => set("enabled", on)} />
      <Input
        label={t("business_id")}
        helperText={t("business_id_help")}
        placeholder="123456789"
        inputMode="numeric"
        autoComplete="off"
        dir="ltr"
        maxLength={BUSINESS_ID_INPUT_MAX}
        value={form.businessId}
        onChange={(e) => set("businessId", e.target.value)}
        data-testid="orders-business-id"
      />
      <SwitchRow
        id="orders-auto"
        label={t("auto_confirm", { count: form.cap || DEFAULT_CAP })}
        checked={form.auto_confirm}
        onChange={(on) =>
          setForm((old) =>
            on
              ? { ...old, auto_confirm: true, capBefore: old.cap, cap: old.cap || String(DEFAULT_CAP) }
              : // Off again: give back the cap she had before, so the default
                // filled in for auto-confirm never becomes a silent limit.
                { ...old, auto_confirm: false, cap: old.capBefore ?? old.cap }
          )
        }
      />
      {/* MEH-3216 gaps: one cap per slot, by hand or automatic — the server
          stops offering a slot that holds this many open orders. */}
      <Helped id={`${uid}cap`} field="slot_cap" label={t("slot_cap")}>
        <Input id={`${uid}cap`} inputMode="numeric" dir="ltr" value={form.cap} onChange={(e) => set("cap", e.target.value)} data-testid="orders-slot-cap" />
      </Helped>
      <SwitchRow id="orders-shabbat" label={t("shabbat")} checked={form.shabbat_observant} onChange={(on) => set("shabbat_observant", on)} />
      <Helped id={`${uid}min`} field="min_order" label={t("min_order")}>
        <Input id={`${uid}min`} inputMode="decimal" dir="ltr" value={form.minimum} onChange={(e) => set("minimum", e.target.value)} data-testid="orders-min-order" />
      </Helped>
      <TimingFields form={form} set={set} />
      {state.error && <InlineMessage tone="error">{state.error}</InlineMessage>}
      {state.saved && <InlineMessage tone="success">{t("saved")}</InlineMessage>}
      <Button onClick={save} loading={state.busy} data-testid="orders-settings-save">{t("save")}</Button>
    </details>
  );
}
