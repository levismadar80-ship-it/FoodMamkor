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
 *           Refs MEH-4467 (the parcel moved to the shop editor's delivery card)
 */

import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { CaretDown } from "@phosphor-icons/react";
import { Link } from "@/i18n/navigation";
import { BUSINESS_TERMS_PATH } from "@/lib/legal-paths";

import BusinessIdField from "@/components/dashboard/orders/BusinessIdField";
import SellerAddressField from "@/components/dashboard/orders/SellerAddressField";

import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import revealOnMount from "@/lib/reveal-on-mount";
import Select from "@/components/ui/Select";
import { detailToMessage } from "@/lib/errors";
import { agorotFromInput, saveSettings, shekelsPlain } from "@/lib/product-orders";
import { applySettingsDraft } from "@/lib/order-setup-draft";
import { filledKeys } from "@/lib/form-draft";
import { useSeen } from "@/lib/use-seen";
import { applyStyle } from "@/lib/order-style";
import HoursChoice from "./HoursChoice";
import OrderSettingsAdvanced from "./OrderSettingsAdvanced";
import OrderApprovalChoice, { applyApproval, capAskedHere } from "./OrderApprovalChoice";
import { Helped, PageDeliveryLink, SettingsGroup, SwitchRow } from "./OrderSettingsFields";
import SHARED from "@/lib/server-constants.json";
import { PRICING_PATH, currentPriceList } from "@/lib/pricing";
import { uiNames } from "@/components/ui/UiNames";

// MEH-4021: up to a week, the server's cap for both fields (PRODUCT_ORDER_MAX_*_HOURS,
// via lib/server-constants.json): a choice above it is never offered.
const HOUR_CAP = Math.min(SHARED.order_max_cutoff_hours, SHARED.order_max_lead_hours);
const HOUR_CHOICES = [0, 1, 2, 3, 6, 12, 24, 48, 72, 96, 120, 168].filter((h) => h <= HOUR_CAP);
// MEH-4012: the server's default, for settings read before the field existed.
const DEFAULT_HORIZON_DAYS = SHARED.order_horizon_default_days;
// MEH-4389: how many days ahead a custom request must ask (the server's default).
const CUSTOM_DEFAULT_DAYS = SHARED.custom_request_default_lead_days;
const CUSTOM_DAY_CHOICES = [1, 2, 3, 5, 7, 10, 14, 21, 30];
// MEH-4009: a problem with a field under «הגדרות מתקדמות» opens it.
// Keep in step with the problem keys toBody returns.
const ADVANCED_PROBLEMS = new Set(["bad_amount", "cap_required"]);
// The draft fields that land under «הגדרות מתקדמות» (lead time is in view).
const ADVANCED_DRAFT_KEYS = ["slot_cap", "cancel_cutoff_hours", "min_order", "slot_minutes"];

// MEH-3216: «מספר עוסק או ח״פ» — 9 digits; 8 is a ת״ז-based number typed
// without its leading zero. The server applies the same rule.
const BUSINESS_ID_DIGITS = SHARED.business_id_digits;
const BUSINESS_ID_SHORT = SHARED.business_id_short;

/** What she typed → nine digits, null when blank, or NaN when it is not a number. */
export function businessIdFromInput(typed) {
  // Spaces, dashes of every kind and the direction marks a Hebrew paste carries.
  const digits = String(typed ?? "").replace(/[\s\-\u2010-\u2015\u200e\u200f\u202a-\u202e\u2066-\u2069\u200b\ufeff]/g, "");
  if (!digits) return null;
  if (!/^[0-9]+$/.test(digits) || digits.length < BUSINESS_ID_SHORT || digits.length > BUSINESS_ID_DIGITS) return Number.NaN;
  return digits.padStart(BUSINESS_ID_DIGITS, "0");
}

/**
 * Does the last digit fit the other eight? ת״ז, עוסק and ח״פ share one rule
 * (backend twin: schemas/product_orders.py mistyped_business_id).
 * @param {string} digits nine digits
 */
function businessIdAddsUp(digits) {
  const total = [...digits].reduce((sum, d, i) => {
    const n = Number(d) * (1 + (i % 2));
    return sum + Math.floor(n / 10) + (n % 10);
  }, 0);
  return total > 0 && total % 10 === 0;
}

/** Settings → the form's string fields. */
function toForm(settings) {
  return {
    ...settings,
    cap: String(settings.auto_confirm_slot_cap ?? ""),
    minimum: (settings.min_order_agorot ?? null) === null ? "" : shekelsPlain(settings.min_order_agorot),
    businessId: settings.business_id_number ?? "",
    sellerAddress: settings.seller_address ?? "",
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
  // A number saved before this check stays: only a new one is held to it.
  if (businessId && businessId !== form.business_id_number && !businessIdAddsUp(String(businessId))) return { problem: "business_id_check" };
  if (form.enabled && !businessId) return { problem: "business_id_required" };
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
      seller_address: form.sellerAddress?.trim() || null,
      // MEH-4389: custom requests (the «משהו שלא ברשימה?» row) and their days ahead.
      custom_requests: Boolean(form.custom_requests),
      custom_lead_days: form.custom_lead_days ?? CUSTOM_DEFAULT_DAYS,
      // The parcel (MEH-4293) is edited with the shop's delivery: not sent, so it stays.
    },
  };
}

/**
 * @param {{ settings: any, onSaved: (settings: any) => void, collapsed?: boolean, draft?: Record<string, unknown> | null, style?: any, page?: any, reportDirty?: (key: string, dirty: boolean) => void }} props
 *   collapsed: start closed — the page closes it once ordering is set up,
 *   so the tab opens on the orders and the one-time settings wait a tap away.
 *   draft: an order-setup draft (MEH-3752); each new one fills the numbers,
 *   and she saves with the usual button.
 *   style: an «איך מזמינים אצלכם?» answer (MEH-4011, lib/order-style.js);
 *   each new one fills the timings and auto-confirm, which she then saves.
 *   page: the delivery terms on the business page (lib/order-delivery-terms.js).
 */
export default function OrderSettingsCard({ settings, onSaved, collapsed = false, draft = null, style = null, page = null, reportDirty = () => {} }) {
  const t = useTranslations("dashboard.producer.orders.settings");
  const tActions = useTranslations("dashboard.producer.orders.actions");
  const tDelivery = useTranslations("dashboard.producer.delivery");
  const costLink = (/** @type {string} */ href) => function CostLink(/** @type {any} */ chunks) {
    return <Link href={href} className="text-primary underline underline-offset-4">{chunks}</Link>;
  };
  // MEH-4467: the stored notice stops at a week; a page that states more is
  // what customers are held to, so the choice says the same number.
  const tProducts = useTranslations("dashboard.producer.orders.products");
  const leadLabel = (/** @type {number} */ hours) =>
    hours === SHARED.order_max_lead_hours && page?.leadDays * 24 > hours
      ? tProducts("lead_option", { n: page.leadDays })
      : t("lead_hours", { hours });
  const uid = useId();
  const [form, setForm] = useState(() => toForm(settings));
  const opened = useSeen(settings); // MEH-3625: two windows on the same settings
  const [state, setState] = useState(/** @type {{ busy?: boolean, error?: string|null, idError?: string, saved?: string }} */ ({}));
  const idField = useRef(/** @type {HTMLInputElement | null} */ (null));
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
  // MEH-4467: an edit not saved yet keeps her on the page (hooks/useUnsavedGuard.js).
  const [baseline, setBaseline] = useState(() => JSON.stringify(form));
  const dirty = JSON.stringify(form) !== baseline;
  useEffect(() => {
    reportDirty("orderSettings", dirty);
    return () => reportDirty("orderSettings", false);
  }, [dirty, reportDirty]);

  const save = async () => {
    const { body, problem } = toBody(form);
    // «המספר לא תקין» far down by the save button does not say which number.
    if (problem?.startsWith("business_id_")) {
      idField.current?.focus();
      return setState({ idError: t(problem) });
    }
    if (problem) {
      if (ADVANCED_PROBLEMS.has(problem) && !(problem === "cap_required" && capAskedHere(form))) setAdvanced(true);
      return setState({ error: t(problem) });
    }
    setState({ busy: true });
    // MEH-4467: «נשמר» is said about this form; an edit after the tap hides it.
    const sent = JSON.stringify(form);
    try {
      const stored = await saveSettings(opened.add(body));
      opened.saved(body, { data: stored });
      onSaved(stored);
      setBaseline(sent);
      return setState({ saved: sent });
    } catch (err) {
      setAdvanced(true); // the server's refusal may concern a field in there
      return setState({ error: detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || tActions("failed") });
    }
  };

  return (
    <Card as="details"
      open={!collapsed}
      className="group space-y-3"
      id="order-settings"
      data-testid="order-settings"
    >
      <summary className="flex items-center justify-between gap-3 cursor-pointer list-none min-h-touch focus-ring rounded-sm [&::-webkit-details-marker]:hidden">
        <Heading level={2} size={3}>{t("title")}</Heading>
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
      <BusinessIdField value={form.businessId} onChange={(value) => { set("businessId", value); setState((old) => ({ ...old, idError: undefined })); }} error={state.idError} inputRef={idField} />
      <SellerAddressField value={form.sellerAddress} onChange={(value) => set("sellerAddress", value)} />
      <OrderApprovalChoice form={form} set={set} onPick={(picked) => setForm((old) => applyApproval(old, picked))} />
      <SettingsGroup title={t("group_ordering")}>
        <Helped id={`${uid}lead`} field="lead_time_hours" label={t("lead_time")}>
          <HoursChoice id={`${uid}lead`} value={form.lead_time_hours} choices={HOUR_CHOICES}
            optionLabel={leadLabel} onChange={(hours) => set("lead_time_hours", hours)} testId="orders-lead" />
        </Helped>
        {/* MEH-4389: a custom request, answered with a price. In view: a business
            that takes event orders looks for it here, not under «מתקדמות». */}
        <SwitchRow id="orders-custom" label={t("custom_requests")} checked={Boolean(form.custom_requests)}
          onChange={(on) => set("custom_requests", on)}
          state={t(form.custom_requests ? "state_custom_on" : "state_custom_off")} />
        {form.custom_requests ? (
          <div className="space-y-2" data-testid="orders-custom-panel">
            <p className="text-xs text-fg-muted">{uiNames(t("custom_hint"))}</p>
            <Select id={`${uid}custom-days`} label={t("custom_lead_days")} value={form.custom_lead_days ?? CUSTOM_DEFAULT_DAYS}
              onChange={(e) => set("custom_lead_days", Number(e.target.value))} data-testid="orders-custom-days">
              {CUSTOM_DAY_CHOICES.map((days) => (
                <option key={days} value={days}>{t("custom_days", { days })}</option>
              ))}
            </Select>
          </div>
        ) : null}
      </SettingsGroup>
      {settings.enabled || settings.shipping_enabled ? (
        <SettingsGroup title={tDelivery("offers_delivery")}>
          <p className="text-sm text-fg-muted" data-testid="orders-delivery-elsewhere">
            {t(settings.shipping_enabled ? "state_shipping_on" : "state_shipping_off")} <PageDeliveryLink />
          </p>
        </SettingsGroup>
      ) : null}
      <OrderSettingsAdvanced form={form} set={set} minimums={page?.minimums} hours={HOUR_CHOICES} open={advanced} onToggle={() => setAdvanced(!advanced)} />
      {state.error && <InlineMessage ref={revealOnMount} tone="error">{state.error}</InlineMessage>}
      {state.saved === JSON.stringify(form) && <InlineMessage tone="success">{t("saved")}</InlineMessage>}
      <Button onClick={save} loading={state.busy} data-testid="orders-settings-save">{t("save")}</Button>
    </Card>
  );
}
