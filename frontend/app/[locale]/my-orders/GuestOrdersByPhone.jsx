// @ts-check
"use client";

/**
 * Module:   GuestOrdersByPhone
 * Purpose:  On «ההזמנות שלי», for an account whose phone is not verified: an
 *           order sent without signing in shows up here once the phone it was
 *           sent from is verified. With a phone on the account, the WhatsApp
 *           code card; with none, a phone field first.
 * Touches:  PATCH /users/me (via auth-context updateProfile, the phone only),
 *           POST /users/me/verify-phone + /confirm (via PhoneVerifyCard).
 * Does NOT: read orders. The server decides which guest orders are hers
 *           (backend/app/services/product_order_buyer_scope.py); the page
 *           reads the list again after the phone is verified. Nor does it
 *           bring her here: the menu link appears once the server counts an
 *           order as hers (lib/use-my-orders-nav-gate.js), so a buyer whose
 *           only orders were sent as a guest reaches the page by its link.
 * Related:  MyOrdersClient.jsx, components/PhoneVerifyCard.jsx (variant "user")
 * History:  MEH-4070 (creation; buyer order journey research 30/11/2026, gap 3)
 */

import { useState } from "react";
import { useTranslations } from "next-intl";

import { useAuth } from "@/lib/auth-context";
import { clearMyOrdersNavGate } from "@/lib/my-orders-nav-cache";
import { validateIsraeliPhone } from "@/lib/validators";
import PhoneVerifyCard from "@/components/PhoneVerifyCard";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import InlineMessage from "@/components/ui/InlineMessage";
import SectionHeading from "@/components/ui/SectionHeading";

/** @param {{ onVerified: () => void }} props */
export default function GuestOrdersByPhone({ onVerified }) {
  const t = useTranslations("my_orders.guest_link");
  const { user, updateProfile, refreshUser } = useAuth();
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  if (!user || user.phone_verified) return null;

  const verified = async () => {
    await refreshUser?.();
    clearMyOrdersNavGate(); // the menu link may now have something to show
    onVerified();
  };

  if (user.phone) {
    return (
      <div className="mt-6" data-testid="my-orders-guest-link">
        <PhoneVerifyCard variant="user" title={t("title")} description={t("verify_description")} onVerified={verified} />
      </div>
    );
  }

  const valid = validateIsraeliPhone(phone);
  const save = async () => {
    if (!valid) return;
    setSaving(true);
    setFailed(false);
    try {
      await updateProfile({ phone: phone.trim() });
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="mt-6 rounded-md border border-border bg-surface p-4 space-y-2" data-testid="my-orders-guest-link">
      <SectionHeading size="content">{t("title")}</SectionHeading>
      <p className="text-sm text-fg-muted">{t("add_phone_description")}</p>
      <Input
        size="sm"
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
      <Button size="sm" onClick={save} disabled={!valid || saving} data-testid="my-orders-guest-phone-save">
        {t("save")}
      </Button>
    </section>
  );
}
