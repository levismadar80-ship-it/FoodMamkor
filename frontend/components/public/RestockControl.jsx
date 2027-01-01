// @ts-check
"use client";
/**
 * Module:   RestockControl
 * Purpose:  «לעדכן אותי» where «הוספה» would be, on a product the business
 *           marked «אזל כרגע» (MEH-4000 follow-up, Sapir 29/11, placement A):
 *           compact in the product row, wide in the product sheet. After the
 *           tap: «נשלח לכם מייל כשיחזור» and «ביטול». Signed out: to login and back,
 *           and the ask is finished there (PendingAlerts).
 * Does NOT: show for a product sold out only for today (daily stock): that
 *           product has `in_stock` true, and OrderStepper says «אזל כרגע» (MEH-4503: no nightly reset, so no «today»).
 * Related:  lib/restock-requests.js, components/public/RowOrderControl.jsx,
 *           components/public/ProductSheet.jsx
 * History:  MEH-4000 follow-up (creation, 29/11/2026; copy under Sapir's
 *           «מאשרת כל מה שתחליט», 29/11 19:10)
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Bell } from "@phosphor-icons/react";

import Button from "@/components/ui/Button";
import { useOptionalAuth } from "@/lib/auth-context";
import { useRestockRequest } from "@/lib/restock-requests";
import UnverifiedEmailNotice from "@/components/UnverifiedEmailNotice";
import { isUnverifiedEmailError, refusalText } from "@/lib/errors";
import { RESTOCK_INTENT, setPendingAction } from "@/lib/pending-action";
import { loginHrefBackHere } from "@/lib/safe-redirect";
import { showToast } from "@/lib/toast";
import { showVerifyEmailToast } from "@/lib/verify-email-toast";

/**
 * @param {{ producerId?: string, productId: string, productName: string, wide?: boolean }} props
 */
export default function RestockControl({ producerId, productId, productName, wide = false }) {
  const t = useTranslations("restock");
  const tRoot = useTranslations();
  const auth = useOptionalAuth();
  const signedIn = Boolean(auth?.user);
  const { waits, ask, cancel } = useRestockRequest(producerId, productId, signedIn);
  const [busy, setBusy] = useState(false);
  // MEH-4467: a 403 for an unverified address never succeeds on a retry.
  const [unverified, setUnverified] = useState(false);

  /** @param {() => Promise<void>} action */
  const run = async (action) => {
    setBusy(true);
    setUnverified(false);
    try {
      await action();
    } catch (err) {
      if (!isUnverifiedEmailError(err)) showToast.error(refusalText(err) ?? t("error"));
      else if (wide) setUnverified(true);
      else showVerifyEmailToast(t("needs_verified"), tRoot); // a row has no room for the notice
    } finally {
      setBusy(false);
    }
  };

  const onAsk = () => {
    if (!signedIn) {
      // A full load, not the app router: the row also renders outside one
      // (unit tests, the owner's preview), and login reads the token on load.
      // The ask is kept, and PendingAlerts finishes it when she is back.
      if (producerId) setPendingAction(RESTOCK_INTENT, producerId, { productId: String(productId) });
      window.location.assign(loginHrefBackHere());
      return;
    }
    run(ask);
  };

  const box = wide ? "flex flex-col gap-2" : "flex flex-col items-center gap-0.5 text-center";
  return (
    <span className={box} data-testid="restock-control">
      <span className="text-sm text-fg-muted" data-testid="order-sold-out">{t("sold_out")}</span>
      {waits ? (
        <span className={wide ? "flex items-center gap-2" : "flex flex-col items-center"}>
          <span className="text-xs text-primary" data-testid="restock-waiting">{t("waiting")}</span>
          <Button variant="text" size="sm" busy={busy} onClick={() => run(cancel)} data-testid="restock-cancel">
            {t("cancel")}
            <span className="sr-only"> {productName}</span>
          </Button>
        </span>
      ) : (
        <Button
          variant={wide ? "primary" : "outlined"}
          size={wide ? "md" : "sm"}
          className={wide ? "w-full" : undefined}
          busy={busy}
          onClick={onAsk}
          leadingIcon={wide ? <Bell size={18} aria-hidden="true" /> : undefined}
          data-testid="restock-ask"
        >
          {wide ? t("ask_wide") : t("ask")}
          <span className="sr-only"> {productName}</span>
        </Button>
      )}
      {unverified && <UnverifiedEmailNotice className="mt-1 text-start" text={t("needs_verified")} />}
    </span>
  );
}
