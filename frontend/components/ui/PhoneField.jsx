// @ts-check
"use client";

/**
 * Module:   ui/PhoneField
 * Purpose:  A phone number field: ui/Input with the phone keyboard, typed
 *           left to right.
 * Used by:  no screen yet (register, settings, contact and admin forms).
 * Does NOT: validate or format a number (lib/phone.js), or set autoComplete:
 *           a caller's value beats <AutofillScope>, so a default would offer
 *           the admin's own number in a form about someone else.
 * History:  MEH-4467 (28/12/2026)
 */

import { forwardRef } from "react";
import Input from "./Input";

/**
 * Everything Input takes; `type` is always tel.
 * @type {import("react").ForwardRefExoticComponent<
 *   Omit<import("react").ComponentProps<typeof Input>, "type">
 * >}
 */
const PhoneField = forwardRef(function PhoneField(props, ref) {
  return <Input ref={ref} inputMode="tel" dir="ltr" {...props} type="tel" />;
});

export default PhoneField;
