// @ts-check
"use client";

/**
 * Module:   OrderApprovalChoice
 * Purpose:  «מי מאשר הזמנות?» in the owner's order settings: one question with
 *           three answers (every order by hand, by hand except weekly orders
 *           she approved once, every order by itself), and right under the
 *           last one the number it needs. Two switches whose names nearly
 *           matched stood here before (Sapir 25/12/2026: «קצת מבלבל»).
 * Touches:  nothing itself: the card saves it with the rest of the settings.
 * Does NOT: change what the server stores. The answer is read from, and
 *           written to, auto_confirm and auto_confirm_repeats.
 * Related:  backend/app/services/product_order_menu.py (auto_confirms),
 *           backend/app/services/product_order_repeat.py (confirms_repeat).
 * History:  MEH-4467 (creation).
 */

import { useTranslations } from "next-intl";

import RadioCard from "@/components/ui/RadioCard";
import { DEFAULT_CAP } from "@/lib/order-style";
import { SettingsGroup, SlotCapField } from "./OrderSettingsFields";

/** @typedef {"hand" | "repeats" | "all"} Approval */
/** @type {readonly Approval[]} */
const CHOICES = ["hand", "repeats", "all"];

/** A day order waits for an agreed hour, so nothing there is approved by itself. */
const dayOnly = (/** @type {any} */ form) => form.time_mode === "day";

/** Is the cap asked here, beside the answer that needs it, and not under «מתקדמות»? */
export const capAskedHere = (/** @type {any} */ form) => Boolean(form.auto_confirm) && !dayOnly(form);

/** @param {any} form @returns {Approval} */
const answerOf = (form) => (form.auto_confirm ? "all" : form.auto_confirm_repeats ? "repeats" : "hand");

/** The words that say who approves, for the stored settings. @param {any} settings */
export const approvalKey = (settings) => `approval_${dayOnly(settings) ? "hand" : answerOf(settings)}`;

/**
 * The form after an answer. «all» starts with a cap; leaving it gives back the
 * cap she had before, so the default never becomes a silent limit.
 * @param {any} old @param {Approval} picked
 */
export function applyApproval(old, picked) {
  if (picked === "all") {
    return old.auto_confirm ? old : { ...old, auto_confirm: true, capBefore: old.cap, cap: old.cap || String(DEFAULT_CAP) };
  }
  const cap = old.auto_confirm ? (old.capBefore ?? old.cap) : old.cap;
  return { ...old, auto_confirm: false, auto_confirm_repeats: picked === "repeats", cap };
}

/** @param {{ form: any, set: (key: string, value: any) => void, onPick: (picked: Approval) => void }} props */
export default function OrderApprovalChoice({ form, set, onPick }) {
  const t = useTranslations("dashboard.producer.orders.settings");
  if (dayOnly(form)) {
    return (
      <SettingsGroup title={t("group_approval")}>
        <p className="text-sm text-fg-muted" data-testid="orders-approval-day">{t("approval_day")}</p>
      </SettingsGroup>
    );
  }
  const answer = answerOf(form);
  return (
    <SettingsGroup title={t("group_approval")} choice>
      {CHOICES.map((id) => (
        <RadioCard key={id} id={`orders-approval-${id}`} name="orders-approval" value={id}
          label={t(`approval_${id}`)} hint={t(`approval_${id}_hint`)} checked={answer === id} onPick={onPick} />
      ))}
      {answer === "hand" ? null : (
        <p className="text-sm text-fg-muted" data-testid="orders-approval-weight">{t("approval_weight")}</p>
      )}
      {capAskedHere(form) ? <SlotCapField form={form} set={set} /> : null}
    </SettingsGroup>
  );
}
