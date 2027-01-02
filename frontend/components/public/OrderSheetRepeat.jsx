// @ts-check
"use client";

/**
 * Module:   OrderSheetRepeat
 * Purpose:  «להזמין את זה שוב כל שבוע» in the order sheet (MEH-3933), with the
 *           day and time it will repeat on once a slot is picked.
 * Touches:  PostHog `order_weekly_shown`, `order_weekly_ticked` (no details of
 *           the order). The sheet sends `repeat_weekly` with the order.
 * Does NOT: check the caps (3 per phone, 300 per business), or alcohol: the
 *           server refuses with a Hebrew 409, shown by the sheet like any
 *           refusal. Not shown to a guest: the skip and stop notices go by
 *           email to the buyer's account (MEH-3933 review).
 * Related:  components/public/OrderSheet.jsx, lib/order-repeat.js
 * History:  MEH-3933 (creation, 27/11/2026) · MEH-4467 (the two events)
 */

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";

import Checkbox from "@/components/ui/Checkbox";
import { trackEvent } from "@/lib/analytics";
import { repeatWhen } from "@/lib/order-repeat";
import { usePreviewMode } from "@/lib/preview-mode";

/** @param {{ slot: string, dayOnly?: boolean, checked: boolean, signedIn: boolean, onChange: (checked: boolean) => void }} props */
export default function OrderSheetRepeat({ slot, dayOnly = false, checked, signedIn, onChange }) {
  const t = useTranslations("order_repeat");
  const tDays = useTranslations("product_weekdays");
  // How many buyers saw the offer, once per open form; the tick is counted below.
  // Never in the owner's preview: that is the owner, not a buyer.
  const preview = usePreviewMode();
  const counted = useRef(false);
  useEffect(() => {
    if (!signedIn || preview || counted.current) return;
    counted.current = true;
    trackEvent("order_weekly_shown");
  }, [signedIn, preview]);
  if (!signedIn) return null;
  return (
    <div className="space-y-1">
      <Checkbox
        className="flex items-start gap-2 text-sm text-text"
        checked={checked}
        onChange={(e) => {
          if (e.target.checked && !preview) trackEvent("order_weekly_ticked");
          onChange(e.target.checked);
        }}
        data-testid="order-sheet-repeat"
      >
        {t("sheet_label")}
      </Checkbox>
      {checked && (
        <p className="text-sm text-fg-muted ps-7" data-testid="order-sheet-repeat-hint">
          {slot ? t("sheet_hint", repeatWhen(slot, tDays("days_long"), dayOnly)) : t("sheet_hint_no_slot", { hour: dayOnly ? "open" : "set" })}
        </p>
      )}
    </div>
  );
}
