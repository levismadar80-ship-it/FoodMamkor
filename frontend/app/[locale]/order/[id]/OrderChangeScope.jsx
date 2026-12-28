// @ts-check
"use client";

/**
 * Module:   OrderChangeScope
 * Purpose:  In the «לשנות את ההזמנה» dialog of an order that repeats every
 *           week: change this order only, or the coming weeks too.
 * Touches:  nothing; the dialog acts on the pick when she confirms.
 * Does NOT: show for an order with no active repeat (the dialog decides).
 * Related:  OrderStatusClient.jsx (ChangeDialog), OrderRepeatBlock.jsx,
 *           backend/app/services/product_order_repeat.py
 * History:  MEH-4467 (creation: the repeat went on with the old products and
 *           nothing said so)
 */

import { useTranslations } from "next-intl";

import RadioCard from "@/components/ui/RadioCard";
import { useOptionalAuth } from "@/lib/auth-context";

/** @type {readonly ChangeScope[]} */
const SCOPES = ["once", "weekly"];

/** @typedef {"once" | "weekly"} ChangeScope */

/** @param {{ scope: ChangeScope, disabled: boolean, onPick: (scope: ChangeScope) => void }} props */
export default function OrderChangeScope({ scope, disabled, onPick }) {
  const t = useTranslations("order_status");
  // Only a signed-in buyer can start a repeat, and a link from an email opens
  // this page without a login.
  const signedIn = Boolean(/** @type {any} */ (useOptionalAuth())?.user);
  const hints = { once: t("change_once_hint"), weekly: t(signedIn ? "change_weekly_hint" : "change_weekly_hint_guest") };
  return (
    <fieldset className="space-y-2" data-testid="order-change-scope">
      <legend className="mb-2 font-medium text-text">{t("change_scope")}</legend>
      {SCOPES.map((value) => (
        <RadioCard
          key={value}
          id={`order-change-${value}`}
          name="order-change-scope"
          value={value}
          label={t(`change_${value}`)}
          hint={hints[value]}
          hintSize="sm"
          checked={scope === value}
          disabled={disabled}
          onPick={onPick}
        />
      ))}
    </fieldset>
  );
}
