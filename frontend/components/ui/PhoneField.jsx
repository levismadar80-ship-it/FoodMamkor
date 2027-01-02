// @ts-check
"use client";

/**
 * Module:   PhoneField
 * Purpose:  The one phone field: the same label, side and error text wherever
 *           a person types a number (MEH-4821, Sapir 1/1/2027).
 * Does NOT: decide when to show the error; the form passes `invalid` (the
 *           shared text) or `error` (a text of its own, e.g. from the server).
 *           Does not guess whose number it is: pass autoComplete="tel" for
 *           the person's own. No example inside the field: the label stays
 *           above, and the error shows an example.
 * Related:  components/ui/Input.jsx (direction and keypad), EmailField.jsx,
 *           __tests__/FieldTypeOwner.test.js
 */

import { forwardRef } from "react";
import { useTranslations } from "next-intl";
import Input from "./Input";

/** @type {import("react").ForwardRefExoticComponent<{ invalid?: boolean, error?: import("react").ReactNode, label?: import("react").ReactNode } & Record<string, any> & import("react").RefAttributes<HTMLInputElement>>} */
const PhoneField = forwardRef(function PhoneField({ invalid = false, error, label, ...rest }, ref) {
  // Full key names: the root ships only these words of `forms` (lib/client-messages.js).
  const t = useTranslations();
  const shown = error || (invalid ? t("forms.missing.phone") : undefined);
  return (
    <Input
      ref={ref}
      label={label ?? (rest["aria-label"] ? undefined : t("forms.phone_label"))}
      error={shown}
      {...rest}
      // After the spread on purpose: a caller cannot make it another field.
      type="tel"
    />
  );
});

export default PhoneField;
