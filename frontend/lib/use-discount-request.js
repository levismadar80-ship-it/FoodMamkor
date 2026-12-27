// @ts-check
"use client";
/**
 * Module:   use-discount-request
 * Purpose:  One save or removal of a product's quantity discount: busy while it
 *           runs, the saved product handed on, and what to say when it fails
 *           (the server's own sentence for a refused discount, else `failed`).
 *           For a removal: the words of its «ביטול».
 * Does NOT: choose the route or the copy — each form sends its own. Undo the
 *           end of a sale: the next one waits 30 days, so that button asks first.
 * Related:  components/dashboard/ProductMultiBuyField.jsx,
 *           components/dashboard/ProductQtyPercentField.jsx.
 */

import { useState } from "react";
import { useTranslations } from "next-intl";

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

/**
 * Remove a quantity discount at once. The form sends its own DELETE through
 * `send` and then calls offerUndo with these words and a PUT that saves it back.
 * @param {(product: any) => void} onSaved
 */
export function useRemoveDiscount(onSaved) {
  const t = useTranslations("settings.products.multi_buy");
  const tCommon = useTranslations("common");
  const tError = useTranslations("error");
  const { busy, error, send } = useDiscountRequest(onSaved);
  const words = { message: t("removed"), label: tCommon("undo"), failed: t("undo_failed"), retry: tError("retry") };
  /** @param {() => Promise<{ data: any }>} request */
  const sendRemoval = (request) => send(request, t("remove_failed"));
  return { busy, error, words, sendRemoval };
}
