// @ts-check
"use client";

/**
 * Module:   EmailField
 * Purpose:  The one email field: the same label, side and error text wherever
 *           a person types an address.
 * Does NOT: decide when to show the error; the form passes `invalid`.
 * Related:  components/ui/Input.jsx, components/EmailTypoHint.jsx
 */

import { useTranslations } from "next-intl";
import Input from "@/components/ui/Input";

/** @param {{ invalid?: boolean, error?: import("react").ReactNode, label?: import("react").ReactNode, className?: string } & Record<string, any>} props */
export default function EmailField({ invalid = false, error, label, className = "", ...rest }) {
  const t = useTranslations("auth.register.consumer");
  const tMissing = useTranslations("forms.missing");
  const problem = tMissing(String(rest.value ?? "").trim() ? "email_invalid" : "email");
  return (
    <Input
      type="email"
      autoComplete="email"
      label={label ?? t("fields.email")}
      dir="ltr"
      className={`text-left rtl:text-right ${className}`.trim()}
      error={error || (invalid ? problem : undefined)}
      {...rest}
    />
  );
}
