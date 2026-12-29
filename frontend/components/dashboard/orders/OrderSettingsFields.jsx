// @ts-check
"use client";

/**
 * Module:   OrderSettingsFields
 * Purpose:  The two row shapes the order-settings card is built from: a
 *           labelled switch, and a label with its «?» over a control.
 * Does NOT: hold state or save anything (OrderSettingsCard does).
 * History:  MEH-4009 (moved out of OrderSettingsCard when its rarely-changed
 *           fields went under «הגדרות מתקדמות»).
 */

import { useId } from "react";
import { useTranslations } from "next-intl";

import FieldHelpLabel from "@/components/FieldHelpLabel";
import Input from "@/components/ui/Input";
import Heading from "@/components/ui/Heading";
import Switch from "@/components/ui/Switch";
import SmallTitle from "@/components/ui/SmallTitle";
import Divided from "@/components/ui/Divided";
import { Link } from "@/i18n/navigation";

/**
 * @param {{ id: string, label: string, checked: boolean, onChange: (value: boolean) => void, state?: string, warn?: boolean }} props
 *   state — MEH-4467: one line under the label saying what the switch's
 *   position means right now («כבוי: …» / «פעיל: …»), so a switch is never
 *   bare. warn — amber, for the one «off» that stops orders.
 */
export function SwitchRow({ id, label, checked, onChange, state, warn = false }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1">
      <span className="flex flex-col">
        <SmallTitle as="span" id={id}>{label}</SmallTitle>
        {state ? (
          <span id={`${id}-state`} className={`text-xs ${warn ? "text-warning-700" : "text-fg-muted"}`} data-testid={`${id}-state`}>
            {state}
          </span>
        ) : null}
      </span>
      <Switch
        checked={checked}
        aria-labelledby={id}
        aria-describedby={state ? `${id}-state` : undefined}
        onClick={() => onChange(!checked)}
        data-testid={id}
      />
    </div>
  );
}

/**
 * One subject of the settings card, under its own heading (Refs MEH-4467).
 * `choice`: the heading is a question whose answers are radio buttons.
 * @param {{ title: string, choice?: boolean, children: import("react").ReactNode }} props
 */
export function SettingsGroup({ title, choice = false, children }) {
  const id = useId();
  return (
    <Divided as="section" role={choice ? "radiogroup" : undefined} aria-labelledby={id} className="space-y-3">
      <Heading level={3} size={4} id={id}>{title}</Heading>
      {children}
    </Divided>
  );
}

/** To the delivery terms on the business page, where a second value of the same thing lives. */
export function PageDeliveryLink() {
  const t = useTranslations("dashboard.producer.orders.settings");
  return (
    <Link href="/producer/dashboard/edit#delivery" className="font-semibold text-primary underline underline-offset-4">
      {t("page_delivery_link")}
    </Link>
  );
}

/**
 * A label with its «?» (MEH-3752), over the control the caller renders.
 * @param {{ id: string, field: string, label: string, children: import("react").ReactNode }} props
 */
export function Helped({ id, field, label, children }) {
  const tHelp = useTranslations("dashboard.producer.orders.help");
  return (
    <div>
      <FieldHelpLabel htmlFor={id} label={label} help={tHelp(field)} testId={`order-help-${field}`} />
      {children}
    </div>
  );
}

/**
 * MEH-3216: one cap per slot, by hand or automatic — the server stops offering
 * a slot that holds this many open orders. Automatic approval needs a number,
 * so it is asked beside that answer; otherwise under «הגדרות מתקדמות».
 * @param {{ form: any, set: (key: string, value: any) => void }} props
 */
export function SlotCapField({ form, set }) {
  const t = useTranslations("dashboard.producer.orders.settings");
  const id = useId();
  return (
    <Helped id={id} field="slot_cap" label={t(form.auto_confirm ? "slot_cap" : "slot_cap_optional")}>
      <Input id={id} inputMode="numeric" dir="ltr" value={form.cap} onChange={(e) => set("cap", e.target.value)} data-testid="orders-slot-cap" />
    </Helped>
  );
}
