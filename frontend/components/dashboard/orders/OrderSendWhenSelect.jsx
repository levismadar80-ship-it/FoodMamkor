// @ts-check
"use client";
/**
 * Module:   OrderSendWhenSelect
 * Purpose:  «מתי לשלוח»: a copy with every order, or a backup that is told
 *           only of an order the business left unanswered. One control for the
 *           add form of an extra WhatsApp or email address and for its row.
 * Does NOT: save, or decide when a backup is told: the server does, beside
 *           the reminder it sends the business
 *           (backend/app/services/order_destination_outbox.py `owe_born`).
 * Related:  OrderScopeSelect.jsx (which orders; the same shape),
 *           OrderDestinationForm.jsx, OrderDestinationsCard.jsx
 * History:  MEH-4467 (creation, 26/12/2026)
 */

import { useId } from "react";
import { useTranslations } from "next-intl";

import { PrivateName } from "@/components/PrivateScreen";
import InlineMessage from "@/components/ui/InlineMessage";
import Select from "@/components/ui/Select";
import { BACKUP_STEP } from "@/lib/order-destinations";
import SHARED from "@/lib/server-constants.json";

/**
 * `who`: names the row for a screen reader; without it the label stands alone (a form).
 * `saved`: a row's change was just kept, said right under it.
 * @param {{ value: number, onChange: (step: number) => void, who?: string, saved?: boolean, "data-testid"?: string }} props
 */
export default function OrderSendWhenSelect({ value, onChange, who, saved = false, "data-testid": testId }) {
  const t = useTranslations("dashboard.producer.orders.destinations.when");
  const nameId = useId();
  const tSettings = useTranslations("dashboard.producer.orders.settings");
  return (
    <div className="space-y-2">
      {who && <PrivateName id={nameId}>{`${t("label")}: ${who}`}</PrivateName>}
      <Select
        label={t("label")}
        // It always holds a choice. In the add form (no `who`) it carries the
        // form's star; a row saves on change and has no star to match. The
        // star is aria-hidden, so the name stays the plain words either way.
        required={!who}
        aria-label={who ? undefined : t("label")}
        aria-labelledby={who ? nameId : undefined}
        helperText={value === BACKUP_STEP ? t("backup_hint") : undefined}
        value={value}
        onChange={(/** @type {import("react").ChangeEvent<HTMLSelectElement>} */ e) => onChange(Number(e.target.value))}
        data-testid={testId}
      >
        <option value={1}>{t("now")}</option>
        <option value={BACKUP_STEP}>{t("backup", { hours: SHARED.order_remind_business_after_hours })}</option>
      </Select>
      {saved && <InlineMessage tone="success" data-testid={testId && `${testId}-saved`}>{tSettings("saved")}</InlineMessage>}
    </div>
  );
}
