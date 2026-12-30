// @ts-check
/**
 * Module:   use-changed
 * Purpose:  Does a form say something else than when it opened. Text kept from
 *           an earlier visit (lib/use-kept-draft.js) is what it opened with.
 * Does NOT: know what the server has: a form that saves and stays open compares
 *           with the stored values itself (admin/ProducerForm.jsx).
 */
import { useState } from "react";

/** @param {any} form @returns {boolean} */
export function useChanged(form) {
  const now = JSON.stringify(form);
  const [first] = useState(now);
  return now !== first;
}
