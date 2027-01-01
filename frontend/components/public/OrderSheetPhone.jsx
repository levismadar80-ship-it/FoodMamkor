// @ts-check
"use client";
/**
 * Module:   OrderSheetPhone
 * Purpose:  The phone and its WhatsApp code inside the order sheet: the
 *           number, «שליחת קוד», then the six-digit code field. A guest, and a
 *           logged-in buyer on any other phone, proves it with the code.
 *           A signed-in buyer ordering to her own verified phone gets the
 *           number alone: no code step (MEH-3680), and so does a guest who
 *           proved the number on this device in the last 30 days (MEH-3684).
 * Does NOT: send the order or check the code — the order route checks it
 *           with the order (POST /product-orders), so a code is tried once.
 * Related:  components/public/OrderSheet.jsx, lib/order-sheet.js::askPhoneCode,
 *           backend/app/routers/product_order_buyer.py::send_order_phone_code
 * History:  MEH-3216 stage 5c (creation); MEH-3658 a short label + a help line;
 *           MEH-3680 no code for the account's verified phone; MEH-4015 a
 *           pasted number loses its hidden direction marks; Baymard 20/12 a
 *           wrong number says why once she leaves the field
 */

import { useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import Button from "@/components/ui/Button";
import PhoneField from "@/components/ui/PhoneField";
import OneTimeCodeInput, { CODE_DIGITS } from "@/components/ui/OneTimeCodeInput";
import InlineMessage from "@/components/ui/InlineMessage";
import { detailToMessage } from "@/lib/errors";
import { startHumanCheck } from "@/lib/human-check";
import { askPhoneCode } from "@/lib/order-sheet";
import { usePreviewMode } from "@/lib/preview-mode";
import { stripDirectionMarks, validateIsraeliPhone } from "@/lib/validators";

/**
 * @param {{
 *   producerId: string,
 *   phone: string,
 *   code: string,
 *   verified?: boolean,
 *   onChange: (change: { phone?: string, code?: string }) => void,
 *   help?: string,
 * }} props
 *   help: what the number is for, where it is not an order (a custom request gets a price first).
 */
export default function OrderSheetPhone({ producerId, phone, code, verified = false, onChange, help }) {
  const t = useTranslations("producer.detail.order_sheet");
  const locale = useLocale();
  const apiError = useTranslations("error.api");
  const [sentTo, setSentTo] = useState(/** @type {string | null} */ (null));
  // MEH-4467: the robot check's tick box, when there is one, shows in here.
  const box = useRef(/** @type {HTMLDivElement | null} */ (null));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  // Baymard 20/12: a wrong number said in words, not only a grey button.
  // Shown once she has left the field (never while she first types), and
  // gone the moment the number is right.
  const [left, setLeft] = useState(false);
  const valid = validateIsraeliPhone(phone);
  // This is the WhatsApp-code validator. A verified or manual order sends
  // without a code and keeps the order endpoint's existing phone validation.
  const badNumber = !verified && left && phone.trim() !== "" && !valid;
  // MEH-3746: the owner's preview sends no WhatsApp code.
  const preview = usePreviewMode();

  const ask = async () => {
    setBusy(true);
    setError(null);
    try {
      await askPhoneCode({ producerId, phone, locale }, box.current);
      setSentTo(phone.trim());
      onChange({ code: "" }); // the old code is dead, and a full box would not take the new one
    } catch (err) {
      setError(detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || t("code_failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={box} className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 basis-32">
          <PhoneField
            label={t("phone")}
            required
            autoComplete="tel"
            value={phone}
            onChange={(e) => {
              // MEH-4015: a pasted number's hidden direction marks never reach the server.
              onChange({ phone: stripDirectionMarks(e.target.value), code: "" });
              setSentTo(null);
              if (!preview && !verified) startHumanCheck("order_phone_code"); // ready by «send code»
            }}
            onFocus={() => preview || verified || startHumanCheck("order_phone_code")}
            onBlur={() => setLeft(true)}
            error={badNumber ? apiError("order_destination_bad_phone") : undefined}
            className="flex-1"
            // With an error, Input ties the field to it; a prop here, even
            // undefined, would override that.
            {...(badNumber || sentTo || verified ? {} : { "aria-describedby": "order-sheet-phone-help" })}
            data-testid="order-sheet-phone"
          />
        </div>
        {/* MEH-3680: one tree either way, so the field keeps focus when
            `verified` flips while she types. */}
        {!verified && <Button type="button" variant="outlined" busy={busy} disabled={preview || !valid} onClick={ask} className="shrink-0 whitespace-nowrap" data-testid="order-sheet-send-code">
          {t(sentTo ? "send_code_again" : "send_code")}
        </Button>}
      </div>
      {/* MEH-3658: the label says what the field is; this says what it is for. */}
      {!badNumber && !sentTo && !verified && <p id="order-sheet-phone-help" className="text-xs text-fg-muted" data-testid="order-sheet-phone-help">{help ?? t("phone_help")}</p>}
      {error && <InlineMessage tone="error">{error}</InlineMessage>}
      {sentTo && !verified && (
        <OneTimeCodeInput
          label={t("code")}
          helperText={t("code_sent")}
          required
          pattern={`[0-9]{${CODE_DIGITS}}`}
          value={code}
          onChange={(next) => onChange({ code: next })}
          data-testid="order-sheet-code"
        />
      )}
    </div>
  );
}
