// @ts-check
"use client";

/**
 * Module:   lib/use-latest-phone-proof
 * Purpose:  An order form, or the guest-orders row, opened by an account whose phone reads «not
 *           verified» re-reads the account once: she may have proved the phone
 *           since this page loaded, with the dashboard's code, when claiming
 *           a ready page, or in another tab.
 * Touches:  GET /auth/me (refreshUser), once per opened form and account.
 * Does NOT: decide who needs a code: the form compares `phone_verified` and
 *           the number itself, and the order route checks again. A failed
 *           read changes nothing, so she gets the code step.
 * Related:  components/public/OrderSheet.jsx, CustomRequestSheet.jsx,
 *           app/[locale]/my-orders/GuestOrdersByPhone.jsx,
 *           lib/use-known-phone.js (the same question for a guest),
 *           backend/app/services/user_phone_verify.py (keep_proved_phone)
 * History:  MEH-4467 (creation)
 */

import { useEffect } from "react";
import { useLatestRef } from "@/lib/use-latest-ref";

/**
 * @param {{ user?: any, refreshUser?: () => Promise<void> } | null} auth
 * @param {boolean} enabled false for the owner's own order, a practice order
 *   and the preview: none of them asks the signed-in account's phone
 */
export function useLatestPhoneProof(auth, enabled) {
  const user = auth?.user ?? null;
  const askFor = enabled && user && !user.phone_verified ? (user.id ?? "account") : null;
  const refresh = useLatestRef(auth?.refreshUser);
  useEffect(() => {
    if (askFor !== null) void refresh.current?.();
  }, [askFor, refresh]);
}
