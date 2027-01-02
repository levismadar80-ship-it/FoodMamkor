// @ts-check
"use client";

/**
 * Module:   EmailField
 * Purpose:  The one email field: the same label, side and error text wherever
 *           a person types an address (MEH-4821, Sapir 1/1/2027).
 * Does NOT: decide when to show the error; the form passes `invalid` (the
 *           shared text) or `error` (a text of its own, e.g. from the server).
 *           Does not guess whose address it is: pass autoComplete="email" for
 *           the person's own. No example inside the field: the label stays
 *           above, and the error shows an example.
 * Related:  components/ui/Input.jsx (direction and keypad), PhoneField.jsx,
 *           components/EmailTypoHint.jsx, __tests__/FieldTypeOwner.test.js
 */

import { forwardRef } from "react";
import { useTranslations } from "next-intl";
import Input from "./Input";

/** @type {import("react").ForwardRefExoticComponent<{ invalid?: boolean, error?: import("react").ReactNode, label?: import("react").ReactNode } & Record<string, any> & import("react").RefAttributes<HTMLInputElement>>} */
const EmailField = forwardRef(function EmailField({ invalid = false, error, label, ...rest }, ref) {
  // Full key names: the root ships only these words of `forms` (lib/client-messages.js).
  const t = useTranslations();
  const problem = String(rest.value ?? "").trim() ? t("forms.missing.email_invalid") : t("forms.missing.email");
  const shown = error || (invalid ? problem : undefined);
  return (
    <Input
      ref={ref}
      label={label ?? (rest["aria-label"] ? undefined : t("forms.email_label"))}
      error={shown}
      {...rest}
      // After the spread on purpose: a caller cannot make it another field.
      type="email"
    />
  );
});

export default EmailField;
