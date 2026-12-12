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

import { useTranslations } from "next-intl";

import FieldHelpLabel from "@/components/FieldHelpLabel";
import Switch from "@/components/ui/Switch";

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
        <span id={id} className="text-sm text-text">{label}</span>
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
