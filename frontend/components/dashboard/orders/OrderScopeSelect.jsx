// @ts-check
"use client";
/**
 * Module:   OrderScopeSelect
 * Purpose:  «אילו הזמנות»: every order, one pickup point's, or deliveries only.
 *           One control for an order-staff member and for an extra WhatsApp or
 *           email address, on the add form and on each row.
 * Does NOT: save. The caller gets the value (lib/order-scope.js `scopeBody`).
 *           Draws nothing where there is nothing to choose, unless the row is
 *           already narrowed.
 * Related:  lib/order-scope.js, OrderDestinationForm.jsx,
 *           OrderDestinationsCard.jsx, components/dashboard/staff/StaffCard.jsx
 * History:  MEH-4467 (creation, 26/12/2026)
 */

import { useId } from "react";
import { useTranslations } from "next-intl";

import { PrivateName } from "@/components/PrivateScreen";
import InlineMessage from "@/components/ui/InlineMessage";
import Select from "@/components/ui/Select";
import { LOST_POINT } from "@/lib/order-scope";
import { pickupPointName } from "@/lib/pickup-point-name";

/**
 * `who`: names the row for a screen reader; without it the label stands alone (a form).
 * `saved`: a row's change was just kept, said right under it.
 * @param {{ groups: import("@/lib/order-scope").OrderGroups, value: string, onChange: (value: string) => void, who?: string, saved?: boolean, "data-testid"?: string }} props
 */
export default function OrderScopeSelect({ groups, value, onChange, who, saved = false, "data-testid": testId }) {
  const t = useTranslations("dashboard.producer.orders.scope");
  const nameId = useId();
  const tAll = useTranslations("home.order_again");
  const tSettings = useTranslations("dashboard.producer.orders.settings");
  if (!groups.split && value === "all") return null;
  const lost = value === LOST_POINT;
  const onePoint = !lost && value !== "all" && value !== "deliveries";
  const hint = lost ? t("lost_hint") : onePoint && groups.delivers ? t("one_point_hint") : undefined;
  return (
    <div className="space-y-2">
      {who && <PrivateName id={nameId}>{`${t("label")}: ${who}`}</PrivateName>}
      <Select
        label={t("label")}
        aria-labelledby={who ? nameId : undefined}
        helperText={hint}
        value={value}
        onChange={(/** @type {import("react").ChangeEvent<HTMLSelectElement>} */ e) => onChange(e.target.value)}
        data-testid={testId}
      >
        {lost && <option value={LOST_POINT} disabled>{t("lost")}</option>}
        <option value="all">{tAll("all")}</option>
        {groups.points.map((p) => <option key={p.id} value={p.id}>{t("one_point", { place: pickupPointName(p) })}</option>)}
        {(groups.delivers || value === "deliveries") && <option value="deliveries">{t("deliveries")}</option>}
      </Select>
      {saved && <InlineMessage tone="success" data-testid={testId && `${testId}-saved`}>{tSettings("saved")}</InlineMessage>}
    </div>
  );
}
