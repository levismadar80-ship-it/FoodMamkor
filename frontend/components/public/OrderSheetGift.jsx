// @ts-check
"use client";

/**
 * Module:   OrderSheetGift
 * Purpose:  MEH-4876: «שולחים את ההזמנה במתנה» under «משלוח» in the order
 *           sheet, and, once ticked, whom to deliver to: name, phone, greeting.
 *           GiftPayer is the line above the buyer's own fields.
 * Does NOT: send anything to the recipient, or let the browser offer the
 *           buyer's own saved details for them (AutofillScope). The address
 *           stays in the sheet's own city and address fields below.
 * Related:  components/public/OrderSheet.jsx, lib/order-gift.js
 * History:  MEH-4876 (creation)
 */

import { useId, useState } from "react";
import { useTranslations } from "next-intl";

import Checkbox from "@/components/ui/Checkbox";
import Input from "@/components/ui/Input";
import Textarea from "@/components/ui/Textarea";
import { AutofillScope } from "@/components/ui/autofill-scope";
import { giftPhoneOk } from "@/lib/order-gift";
import SHARED from "@/lib/server-constants.json";
import { serverTextLimit } from "@/lib/server-text-limit";
import { stripDirectionMarks } from "@/lib/validators";

/**
 * @param {{
 *   gift: import("@/lib/order-gift").GiftForm,
 *   onChange: (gift: import("@/lib/order-gift").GiftForm) => void,
 * }} props
 */
export default function OrderSheetGift({ gift, onChange }) {
  const t = useTranslations("producer.detail.order_sheet.gift");
  const tErr = useTranslations("error.api");
  const heading = useId();
  // As in OrderSheetPhone: a wrong number is said once she has left the field.
  const [left, setLeft] = useState(false);
  const badPhone = left && gift.phone.trim() !== "" && !giftPhoneOk(gift.phone);
  const set = (/** @type {Partial<typeof gift>} */ change) => onChange({ ...gift, ...change });
  return (
    <div className="space-y-3">
      <Checkbox className="text-sm text-text" checked={gift.on} onChange={(e) => set({ on: e.target.checked })} data-testid="order-sheet-gift">
        {t("tick")}
      </Checkbox>
      {gift.on && (
        <AutofillScope>
          <div role="group" aria-labelledby={heading} className="space-y-4" data-testid="order-sheet-gift-fields">
            <p id={heading} className="font-semibold text-text">{t("heading")}</p>
            <Input label={t("name")} required value={gift.name} {...serverTextLimit(SHARED.order_gift_name_max)} onChange={(e) => set({ name: e.target.value })} data-testid="order-sheet-gift-name" />
            <Input
              label={t("phone")}
              required
              type="tel"
              inputMode="tel"
              dir="ltr"
              value={gift.phone}
              onChange={(e) => set({ phone: stripDirectionMarks(e.target.value) })}
              onBlur={() => setLeft(true)}
              error={badPhone ? tErr("order_gift_phone") : undefined}
              helperText={t("phone_help")}
              data-testid="order-sheet-gift-phone"
            />
            <Textarea
              label={t("message")}
              value={gift.message}
              {...serverTextLimit(SHARED.order_gift_message_max)}
              rows={2}
              placeholder={t("message_example")}
              helperText={t("message_help")}
              onChange={(/** @type {any} */ e) => set({ message: e.target.value })}
              data-testid="order-sheet-gift-message"
            />
          </div>
        </AutofillScope>
      )}
    </div>
  );
}

/** Above the buyer's own name and phone, so nobody types the recipient's twice. @param {{ gift: object | null }} props */
export function GiftPayer({ gift }) {
  const t = useTranslations("producer.detail.order_sheet.gift");
  if (!gift) return null;
  return (
    <div className="space-y-1" data-testid="order-sheet-gift-payer">
      <p className="font-semibold text-text">{t("yours")}</p>
      <p className="text-sm text-fg-muted">{t("payment")}</p>
    </div>
  );
}
