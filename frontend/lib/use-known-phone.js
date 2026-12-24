// @ts-check
"use client";

/**
 * Module:   lib/use-known-phone
 * Purpose:  May this browser order to the phone on the form without a WhatsApp
 *           code? The server answers from a cookie the page cannot read: a
 *           guest who proved the phone here in the last 30 days (MEH-3684).
 * Touches:  POST /product-orders/phone-known (the phone goes in the body,
 *           never in a URL), once per whole valid number.
 * Does NOT: decide anything: the order route checks the same cookie again, and
 *           a refusal brings the code step back (`codeAsked` in the sheets).
 *           Any failure here reads as «not known», so she gets the code step.
 * Related:  components/public/OrderSheet.jsx, CustomRequestSheet.jsx,
 *           backend/app/services/product_order_device.py
 * History:  MEH-3684 (creation)
 */

import api from "@/lib/api";
import { PhoneKnownProductOrdersPhoneKnownPostResponse } from "@/lib/generated/api.zod";
import { useKeyedRead } from "@/lib/use-keyed-read";
import { validateIsraeliPhone } from "@/lib/validators";

/**
 * @param {string} phone the text in the field
 * @param {boolean} enabled false for a signed-in buyer, the owner's own order
 *   and the preview: none of them is remembered by device
 */
export function useKnownPhone(phone, enabled) {
  const key = enabled && validateIsraeliPhone(phone) ? phone.trim() : null;
  const { data, error, loading } = useKeyedRead(key, async () => {
    const res = await api.post("/product-orders/phone-known", { phone: key });
    return PhoneKnownProductOrdersPhoneKnownPostResponse.parse(res.data).known;
  });
  // `data` outlives its key while the next number loads, so both are checked.
  return !loading && !error && data === true;
}
