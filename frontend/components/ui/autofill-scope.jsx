// @ts-check
"use client";

import { createContext, useContext } from "react";
import { OTHERS_DETAILS_AUTOCOMPLETE } from "@/lib/others-details-autocomplete";

/**
 * AutofillScope — says, once for a whole screen, "the fields in here hold
 * SOMEONE ELSE'S details" (MEH-4467).
 *
 * Module:   AutofillScope
 * Purpose:  Chrome/Edge offer the signed-in person's OWN saved email, phone,
 *           name and address in any matching field, and ignore
 *           autocomplete="off" for them. Inside `<AutofillScope>` every
 *           ui/Input and ui/Textarea that has no `autoComplete` of its own gets
 *           the unrecognised token (lib/others-details-autocomplete.js), which
 *           turns Chrome's guessing off for that field. Safari is not
 *           controlled by this.
 * Does NOT: touch a field that sets its own `autoComplete`, or a password
 *           field (password managers must keep working). Does not reach a raw
 *           <input> that bypasses ui/.
 * Used by:  app/[locale]/admin/layout.js (every admin screen is about other
 *           people's businesses), the recommend form, the staff invite field,
 *           the owner's secondary phone.
 * History:  MEH-4467.
 *
 * @param {{ others?: boolean, children?: import("react").ReactNode }} props
 *   `others={false}` opens a nested scope that is the person's own again.
 */
const AutofillScopeContext = createContext(false);

export function AutofillScope({ others = true, children }) {
  return <AutofillScopeContext.Provider value={others}>{children}</AutofillScopeContext.Provider>;
}

/**
 * The autocomplete value a ui field falls back to when the caller gave none:
 * the token inside an `others` scope, otherwise undefined (attribute omitted).
 * @param {string} [type] the field's type; a password field never gets it.
 * @returns {string | undefined}
 */
export function useScopedAutoComplete(type) {
  const others = useContext(AutofillScopeContext);
  return others && type !== "password" ? OTHERS_DETAILS_AUTOCOMPLETE : undefined;
}
