// @ts-check
"use client";

/**
 * Module:   GuestOrdersByPhone
 * Purpose:  On «ההזמנות שלי», for an account whose phone is not verified: an
 *           order sent without signing in shows up here once the phone it was
 *           sent from is verified. Closed, one row: a question and a button.
 *           Open, with a phone on the account, the WhatsApp code; with none,
 *           a phone field first.
 * Touches:  PATCH /users/me (via auth-context updateProfile, the phone only),
 *           POST /users/me/verify-phone + /confirm (via PhoneVerifyCard).
 * Does NOT: read orders. The server decides which guest orders are hers
 *           (backend/app/services/product_order_buyer_scope.py); the page
 *           reads the list again after the phone is verified. Nor does it
 *           bring her here: the menu link appears once the server counts an
 *           order as hers (lib/use-my-orders-nav-gate.js), so a buyer whose
 *           only orders were sent as a guest reaches the page by its link.
 * Related:  MyOrdersClient.jsx, components/PhoneVerifyCard.jsx (variant "user")
 * History:  MEH-4070 (creation; buyer order journey research 30/11/2026, gap 3);
 *           23/12/2026 a closed row (Sapir's decision card: most visitors to
 *           the page have no such order, and the form was always open).
 */

import { useId, useState } from "react";
import { useTranslations } from "next-intl";

import { useAuth } from "@/lib/auth-context";
import { clearMyOrdersNavGate } from "@/lib/my-orders-nav-cache";
import { focusWhenShown } from "@/lib/focus-when-shown";
import { validateIsraeliPhone } from "@/lib/validators";
import PhoneVerifyCard, { isUserOtpPending } from "@/components/PhoneVerifyCard";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import InlineMessage from "@/components/ui/InlineMessage";
import { useLatestPhoneProof } from "@/lib/use-latest-phone-proof";
import { useMissingFields } from "@/lib/use-missing-fields";

/** @param {{ onVerified: () => void }} props */
export default function GuestOrdersByPhone({ onVerified }) {
  const t = useTranslations("my_orders.guest_link");
  const tRoot = useTranslations();
  const tMissing = useTranslations("forms.missing");
  const auth = useAuth();
  const { user, updateProfile, refreshUser } = auth;
  useLatestPhoneProof(auth, true);
  const bodyId = useId();
  // Reading the code in WhatsApp can make a phone reload this tab: with a code
  // on its way the row comes back open, on the code box. Safe in the first
  // render: the component draws nothing before the lists load in the browser.
  const [open, setOpen] = useState(isUserOtpPending);
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [numberSaved, setNumberSaved] = useState(false);

  const missing = useMissingFields([
    { id: "my-orders-guest-phone", problem: !validateIsraeliPhone(phone) && tMissing("phone") },
  ]);

  if (!user || user.phone_verified) return null;

  const verified = async () => {
    await refreshUser?.();
    clearMyOrdersNavGate(); // the menu link may now have something to show
    onVerified();
  };

  const save = async () => {
    if (missing.stop()) return;
    setSaving(true);
    setFailed(false);
    try {
      await updateProfile({ phone: phone.trim() });
      setNumberSaved(true);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card as="section" className="mt-6" data-testid="my-orders-guest-link">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="min-w-24 flex-1 font-semibold text-text">{t("title")}</p>
        <Button
          variant={open ? "ghost" : "outlined"}
          size="sm"
          className="shrink-0"
          aria-expanded={open}
          aria-controls={open ? bodyId : undefined}
          onClick={() => setOpen(!open)}
          data-testid="my-orders-guest-toggle"
        >
          {open ? tRoot("common.date_field.cancel") : t("open")}
        </Button>
      </div>
      {open && (
        <div id={bodyId} className="mt-3">
          {user.phone ? (
            // The number was just saved and its button is gone: the next step takes the focus, so it is read out.
            <div ref={numberSaved ? focusWhenShown : undefined} tabIndex={-1} className="focus:outline-none">
              <PhoneVerifyCard variant="user" bare description={t("verify_description")} onVerified={verified} />
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-fg-muted">{t("add_phone_description")}</p>
              <Input
                size="sm"
                id="my-orders-guest-phone"
                error={missing.of("my-orders-guest-phone")}
                type="tel"
                autoComplete="tel"
                dir="ltr"
                className="text-start"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                aria-label={t("phone_label")}
                placeholder="050-1234567"
                data-testid="my-orders-guest-phone"
              />
              {failed && <InlineMessage>{t("save_error")}</InlineMessage>}
              <Button size="sm" className="w-full sm:w-auto" onClick={save} busy={saving} data-testid="my-orders-guest-phone-save">
                {t("save")}
              </Button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
