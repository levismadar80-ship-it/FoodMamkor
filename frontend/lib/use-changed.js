// @ts-check
/**
 * Module:   use-changed
 * Purpose:  Does a form say something else than what it starts from (the saved
 *           item, or an empty form). Text kept from an earlier visit
 *           (lib/use-kept-draft.js) was never saved, so it counts as a change.
 *           Pass everything the form saves, also what is kept beside `form`.
 * Does NOT: know what the server has: a form that saves and stays open compares
 *           with the stored values itself (admin/ProducerForm.jsx).
 */
import { useState } from "react";

/** @param {any} form @param {any} start  read once, when the form opens @returns {boolean} */
export function useChanged(form, start) {
  const [first] = useState(() => JSON.stringify(start));
  return JSON.stringify(form) !== first;
}
