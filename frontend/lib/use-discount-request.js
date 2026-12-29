// @ts-check
"use client";
/**
 * Module:   use-discount-request
 * Purpose:  One save or removal of a product's quantity discount: busy while it
 *           runs, the saved product handed on, and what to say when it fails
 *           (the server's own sentence for a refused discount, else `failed`).
 * Does NOT: choose the route or the copy — each form sends its own.
 * Related:  components/dashboard/ProductMultiBuyField.jsx,
 *           components/dashboard/ProductQtyPercentField.jsx.
 */

import { useState } from "react";

import { detailToMessage } from "@/lib/errors";

const REFUSED = 409; // the discount breaks a rule; the detail says which

/** @param {(product: any) => void} onSaved */
export function useDiscountRequest(onSaved) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  /** @param {() => Promise<{ data: any }>} request @param {string} failed */
  const send = async (request, failed) => {
    setBusy(true);
    setError("");
    try {
      const { data } = await request();
      onSaved(data);
    } catch (err) {
      const res = /** @type {any} */ (err)?.response;
      setError((res?.status === REFUSED && detailToMessage(res.data?.detail)) || failed);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, send };
}
