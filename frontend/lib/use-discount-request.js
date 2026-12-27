// @ts-check
"use client";
/**
 * Module:   use-discount-request
 * Purpose:  One save or removal of a product's quantity discount: busy while it
 *           runs, the saved product handed on, and what to say when it fails
 *           (the server's own sentence for a refused discount, else `failed`).
 *           A removed quantity discount offers «ביטול», which saves it back.
 * Does NOT: choose the route or the copy — each form sends its own. Undo the
 *           end of a sale: the next one waits 30 days, so that button asks first.
 * Related:  components/dashboard/ProductMultiBuyField.jsx,
 *           components/dashboard/ProductQtyPercentField.jsx.
 */

import { useState } from "react";
import { useTranslations } from "next-intl";

import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import { offerUndo } from "@/lib/offer-undo";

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
 * Remove a quantity discount at once, with «ביטול» that saves it back.
 * @param {(product: any) => void} onSaved
 * @param {string} path the discount's own route
 * @param {Record<string, unknown>} stored the discount as that route takes it
 */
export function useRemoveDiscount(onSaved, path, stored) {
  const t = useTranslations("settings.products.multi_buy");
  const tCommon = useTranslations("common");
  const tError = useTranslations("error");
  const { busy, error, send } = useDiscountRequest(onSaved);
  const putBack = async () => onSaved((await api.put(path, stored)).data);
  const remove = () => send(async () => {
    const res = await api.delete(path);
    offerUndo({ id: path, message: t("removed"), label: tCommon("undo"), failed: t("undo_failed"), retry: tError("retry"), undo: putBack });
    return res;
  }, t("remove_failed"));
  return { busy, error, remove };
}
