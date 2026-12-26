// @ts-check
"use client";

/**
 * Module:   useAdminProductSave
 * Purpose:  One write from a product row of the admin edit page: `saving`
 *           while it runs, «נשמר» in a toast when it saved, and the server's
 *           detail (or «השמירה נכשלה») as `error` when it fails.
 * Does NOT: send anything itself, or parse the answer (the caller does).
 * Related:  AdminProductPriceButton.jsx, AdminProductHideButton.jsx.
 * History:  MEH-3926 / MEH-3943 (creation).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import { detailToMessage } from "@/lib/errors";
import { showToast } from "@/lib/toast";

export default function useAdminProductSave() {
  const tErr = useTranslations("settings.products.errors");
  const tCommon = useTranslations("admin.common");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  /** @param {() => Promise<void>} write @returns {Promise<boolean>} true when it saved */
  const run = async (write) => {
    setSaving(true);
    setError("");
    try {
      await write();
      showToast.success(tCommon("saved_check"));
      return true;
    } catch (err) {
      setError(detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || tErr("save_failed"));
      return false;
    } finally {
      setSaving(false);
    }
  };

  return { saving, error, setError, run };
}
