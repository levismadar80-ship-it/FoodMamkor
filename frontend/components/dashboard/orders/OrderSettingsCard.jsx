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
 *           them, never the on/off switches or the business ID); MEH-4021
 *           (both hour lists up to a week, plus «אחר» — HoursChoice.jsx);
 *           MEH-4009 (in view: on/off, business ID, how far ahead, auto-confirm;
 *           the rest under «הגדרות מתקדמות», OrderSettingsAdvanced.jsx; the
 *           auto-confirm label names a cap only when one is set); MEH-4011
 *           (the `style` prop: an «איך מזמינים אצלכם?» answer fills the form);
 *           MEH-4389 (custom requests: the switch and their days ahead);
 *           MEH-4293 («משלוח לכל הארץ», ShippingSettings.jsx)
 */

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { CaretDown } from "@phosphor-icons/react";
import { Link } from "@/i18n/navigation";
import { BUSINESS_TERMS_PATH } from "@/lib/legal-paths";

import BusinessIdField from "@/components/dashboard/orders/BusinessIdField";

import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import Select from "@/components/ui/Select";
import { detailToMessage } from "@/lib/errors";
import { agorotFromInput, saveSettings, shekelsText } from "@/lib/product-orders";
import { applySettingsDraft } from "@/lib/order-setup-draft";
import { filledKeys } from "@/lib/form-draft";
import { useSeen } from "@/lib/use-seen";
import { DEFAULT_CAP, applyStyle } from "@/lib/order-style";
import HoursChoice from "./HoursChoice";
import OrderSettingsAdvanced from "./OrderSettingsAdvanced";
import ShippingSettings, { shippingBody, shippingForm } from "./ShippingSettings"; // MEH-4293
import { Helped, SettingsGroup, SwitchRow } from "./OrderSettingsFields";
import SHARED from "@/lib/server-constants.json";
import { PRICING_PATH, currentPriceList } from "@/lib/pricing";

// MEH-4021: up to a week, the server's cap for both fields (PRODUCT_ORDER_MAX_*_HOURS,
// via lib/server-constants.json): a choice above it is never offered.
const HOUR_CAP = Math.min(SHARED.order_max_cutoff_hours, SHARED.order_max_lead_hours);
const HOUR_CHOICES = [0, 1, 2, 3, 6, 12, 24, 48, 72, 96, 120, 168].filter((h) => h <= HOUR_CAP);
// MEH-4012: the server's default, for settings read before the field existed.
const DEFAULT_HORIZON_DAYS = 14;
// MEH-4389: how many days ahead a custom request must ask (the server's 1..30, default 3).
const CUSTOM_DEFAULT_DAYS = 3;
const CUSTOM_DAY_CHOICES = [1, 2, 3, 5, 7, 10, 14, 21, 30];
// MEH-4009: a problem with a field under «הגדרות מתקדמות» opens it.
// Keep in step with the problem keys toBody returns.
const ADVANCED_PROBLEMS = new Set(["bad_amount", "cap_required"]);
// The draft fields that land under «הגדרות מתקדמות» (lead time is in view).
const ADVANCED_DRAFT_KEYS = ["slot_cap", "cancel_cutoff_hours", "min_order", "slot_minutes"];

/** The cap she typed as a whole number of 1 or more, or null. */
function namedCap(typed) {
  const cap = Number(typed);
  return String(typed ?? "").trim() !== "" && Number.isInteger(cap) && cap >= 1 ? cap : null;
}
// MEH-3216: «מספר עוסק או ח״פ» — 9 digits; 8 is a ת״ז-based number typed
// without its leading zero. The server applies the same rule.
const BUSINESS_ID_DIGITS = 9;
const BUSINESS_ID_SHORT = 8;

/** What she typed → nine digits, null when blank, or NaN when it is not a number. */
export function businessIdFromInput(typed) {
  // Spaces, dashes of every kind and the direction marks a Hebrew paste carries.
  const digits = String(typed ?? "").replace(/[\s\-\u2010-\u2015\u200e\u200f\u202a-\u202e\u2066-\u2069\u200b\ufeff]/g, "");
  if (!digits) return null;
  if (!/^[0-9]+$/.test(digits) || digits.length < BUSINESS_ID_SHORT || digits.length > BUSINESS_ID_DIGITS) return Number.NaN;
  return digits.padStart(BUSINESS_ID_DIGITS, "0");
}

/** Settings → the form's string fields. */
function toForm(settings) {
  return {
    ...settings,
    cap: String(settings.auto_confirm_slot_cap ?? ""),
    minimum: (settings.min_order_agorot ?? null) === null ? "" : shekelsText(settings.min_order_agorot),
    businessId: settings.business_id_number ?? "",
    ...shippingForm(settings),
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
  const shipping = shippingBody(form);
  if (shipping.problem) return { problem: shipping.problem };
  return {
    body: {
      enabled: form.enabled,
      auto_confirm: form.auto_confirm,
      auto_confirm_slot_cap: cap !== null && cap >= 1 ? cap : null,
      auto_confirm_repeats: Boolean(form.auto_confirm_repeats),
      cancel_cutoff_hours: form.cancel_cutoff_hours,
      shabbat_observant: form.shabbat_observant,
      min_order_agorot: minimum,
      slot_minutes: form.slot_minutes,
      lead_time_hours: form.lead_time_hours,
      // MEH-4012: a day only («השעה בתיאום»), and how far ahead.
      time_mode: form.time_mode ?? "slots",
      horizon_days: form.horizon_days ?? DEFAULT_HORIZON_DAYS,
      business_id_number: businessId,
      // MEH-4389: custom requests (the «משהו שלא ברשימה?» row) and their days ahead.
      custom_requests: Boolean(form.custom_requests),
      custom_lead_days: form.custom_lead_days ?? CUSTOM_DEFAULT_DAYS,
      ...shipping.body, // MEH-4293 «משלוח לכל הארץ»
    },
  };
}

/**
 * @param {{ settings: any, onSaved: (settings: any) => void, collapsed?: boolean, draft?: Record<string, unknown> | null, style?: any }} props
 *   collapsed: start closed — the page closes it once ordering is set up,
 *   so the tab opens on the orders and the one-time settings wait a tap away.
 *   draft: an order-setup draft (MEH-3752); each new one fills the numbers,
 *   and she saves with the usual button.
 *   style: an «איך מזמינים אצלכם?» answer (MEH-4011, lib/order-style.js);
 *   each new one fills the timings and auto-confirm, which she then saves.
 */
export default function OrderSettingsCard({ settings, onSaved, collapsed = false, draft = null, style = null }) {
  const t = useTranslations("dashboard.producer.orders.settings");
  const tActions = useTranslations("dashboard.producer.orders.actions");
  const costLink = (/** @type {string} */ href) => function CostLink(/** @type {any} */ chunks) {
    return <Link href={href} className="text-primary underline underline-offset-4">{chunks}</Link>;
  };
  const uid = useId();
  const [form, setForm] = useState(() => toForm(settings));
  const opened = useSeen(settings); // MEH-3625: two windows on the same settings
  const [state, setState] = useState(/** @type {{ busy?: boolean, error?: string|null, saved?: boolean }} */ ({}));
  const [advanced, setAdvanced] = useState(false);
  // A new draft fills the form while rendering (React's "adjust state on a
  // prop change"), once per draft.
  const [applied, setApplied] = useState(/** @type {any} */ (null));
  if (draft && draft !== applied) {
    setApplied(draft);
    setForm((old) => applySettingsDraft(old, draft));
    setState({});
    // Show what the draft filled when it filled a field in there.
    if (filledKeys(draft, { number: ADVANCED_DRAFT_KEYS }).length > 0) setAdvanced(true);
  }
  // MEH-4011: her answer to «איך מזמינים אצלכם?», once per tap.
  const [styled, setStyled] = useState(/** @type {any} */ (null));
  if (style && style !== styled) {
    setStyled(style);
    setForm((old) => applyStyle(old, style));
    setState({});
  }
  const set = (/** @type {string} */ key, /** @type {any} */ value) => setForm((old) => ({ ...old, [key]: value }));

  const save = async () => {
    const { body, problem } = toBody(form);
    if (problem) {
      if (ADVANCED_PROBLEMS.has(problem)) setAdvanced(true);
      return setState({ error: t(problem) });
    }
    setState({ busy: true });
    try {
      const stored = await saveSettings(opened.add(body));
      opened.saved(body, { data: stored });
      onSaved(stored);
      return setState({ saved: true });
    } catch (err) {
      setAdvanced(true); // the server's refusal may concern a field in there
      return setState({ error: detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || tActions("failed") });
    }
  };

  // Refs MEH-4467: only for a business that approves by hand and picks hours;
  // with the general switch on, weekly orders are already covered.
  const repeatsShown = !form.auto_confirm && form.time_mode !== "day";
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
      {/* MEH-3216: what ordering costs, said where it is switched on. During
          the launch period it says what /join/orders says (MEH-4467); after it,
          the commission line. The rate lives in the terms, not here. */}
      <p className="text-sm text-fg-muted" data-testid="orders-commission">
        {SHARED.billing_phase === "launch"
          ? t.rich("commission_launch", { noticeDays: currentPriceList().noticeDays, link: costLink(PRICING_PATH) })
          : t.rich("commission", { link: costLink(`${BUSINESS_TERMS_PATH}#pricing`) })}
      </p>
      <SwitchRow id="orders-enabled" label={t("enabled")} checked={form.enabled} onChange={(on) => set("enabled", on)}
        state={t(form.enabled ? "state_enabled_on" : "state_enabled_off")} warn={!form.enabled} />
      <BusinessIdField value={form.businessId} onChange={(value) => set("businessId", value)} />
      <SettingsGroup title={t("group_approval")}>
        <SwitchRow
          id="orders-auto"
          // MEH-4009: «עד 3» only when a cap is set — an empty field is no limit.
          label={namedCap(form.cap) ? t("auto_confirm", { count: namedCap(form.cap) }) : t("auto_confirm_any")}
          checked={form.auto_confirm}
          // The on-line names the cap it applies, or says every order confirms
          // itself when the field is empty (no limit).
          state={
            !form.auto_confirm
              ? t(repeatsShown && form.auto_confirm_repeats ? "state_auto_off_repeats" : "state_auto_off")
              : namedCap(form.cap)
                ? t("state_auto_on", { count: namedCap(form.cap) })
                : t("state_auto_on_any")
          }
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
        {repeatsShown ? (
          <SwitchRow id="orders-auto-repeats" label={t("auto_repeats")} checked={Boolean(form.auto_confirm_repeats)}
            onChange={(on) => set("auto_confirm_repeats", on)}
            state={t(form.auto_confirm_repeats ? "state_repeats_on" : "state_repeats_off")} />
        ) : null}
      </SettingsGroup>
      <SettingsGroup title={t("group_ordering")}>
        <Helped id={`${uid}lead`} field="lead_time_hours" label={t("lead_time")}>
          <HoursChoice id={`${uid}lead`} value={form.lead_time_hours} choices={HOUR_CHOICES}
            optionLabel={(hours) => t("lead_hours", { hours })} onChange={(hours) => set("lead_time_hours", hours)} testId="orders-lead" />
        </Helped>
        {/* MEH-4389: a custom request, answered with a price. In view: a business
            that takes event orders looks for it here, not under «מתקדמות». */}
        <SwitchRow id="orders-custom" label={t("custom_requests")} checked={Boolean(form.custom_requests)}
          onChange={(on) => set("custom_requests", on)}
          state={t(form.custom_requests ? "state_custom_on" : "state_custom_off")} />
        {form.custom_requests ? (
          <div className="space-y-2" data-testid="orders-custom-panel">
            <p className="text-xs text-fg-muted">{t("custom_hint")}</p>
            <Select id={`${uid}custom-days`} label={t("custom_lead_days")} value={form.custom_lead_days ?? CUSTOM_DEFAULT_DAYS}
              onChange={(e) => set("custom_lead_days", Number(e.target.value))} data-testid="orders-custom-days">
              {CUSTOM_DAY_CHOICES.map((days) => (
                <option key={days} value={days}>{t("custom_days", { days })}</option>
              ))}
            </Select>
          </div>
        ) : null}
      </SettingsGroup>
      <SettingsGroup title={t("group_shipping")}>
        <ShippingSettings form={form} set={set} />
      </SettingsGroup>
      <OrderSettingsAdvanced form={form} set={set} hours={HOUR_CHOICES} open={advanced} onToggle={() => setAdvanced(!advanced)} />
      {state.error && <InlineMessage tone="error">{state.error}</InlineMessage>}
      {state.saved && <InlineMessage tone="success">{t("saved")}</InlineMessage>}
      <Button onClick={save} loading={state.busy} data-testid="orders-settings-save">{t("save")}</Button>
    </details>
  );
}
