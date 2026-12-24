// @ts-check
"use client";

/**
 * Module:   SentAddress
 * Purpose:  On a «we sent you a mail» screen: the address that was typed, and
 *           the way back to the form to fix it. A typo is the usual reason no
 *           mail arrives (MEH-4467).
 * Does NOT: know whether an account exists. It shows the same for every
 *           address (MEH-328), so it stands outside the server's answer block.
 * Related:  app/[locale]/forgot-password/ForgotPasswordClient.jsx ·
 *           app/[locale]/register/RegisterClient.jsx
 */
import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";

/** @param {{ email: string, onEdit: () => void, className?: string, buttonClassName?: string }} props */
export default function SentAddress({ email, onEdit, className = "", buttonClassName = "" }) {
  const t = useTranslations("auth.sent_address");
  return (
    <div className={`text-sm text-text ${className}`} data-testid="sent-address">
      <p className="break-words">
        {t("label")} <bdi dir="ltr" className="font-medium">{email}</bdi>
      </p>
      <Button variant="text" size="sm" className={buttonClassName} onClick={onEdit} data-testid="sent-address-edit">
        {t("edit")}
      </Button>
    </div>
  );
}
