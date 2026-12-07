// @ts-check
"use client";
/**
 * Module:   CustomRequestPhoto
 * Purpose:  The optional photo of a custom request («תמונה לדוגמה»). A
 *           signed-in buyer uploads it; a guest sees a line saying a photo
 *           needs a login, because the route takes only the buyer's own upload.
 * Does NOT: check the file (POST /upload/image does, by its first bytes) or
 *           decide who may attach (product_order_custom._check_image).
 * Related:  components/public/CustomRequestSheet.jsx
 * History:  MEH-4389 step 2ד (creation).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";

import api from "@/lib/api";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import ButtonSpinner from "@/components/ButtonSpinner";
import { detailToMessage } from "@/lib/errors";
import ImageWithFallback from "@/components/ImageWithFallback";

const THUMB_PX = 96;

/** @param {{ signedIn: boolean, value: string, onChange: (url: string) => void }} props */
export default function CustomRequestPhoto({ signedIn, value, onChange }) {
  const t = useTranslations("producer.detail.custom_request");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  if (!signedIn) return <p className="text-xs text-fg-muted" data-testid="custom-request-photo-login">{t("photo_login")}</p>;

  const upload = async (/** @type {any} */ e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await api.post("/upload/image", fd);
      onChange(res.data.url);
    } catch (err) {
      setError(detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || t("photo_failed"));
    } finally {
      setBusy(false);
      e.target.value = "";
    }
  };

  return (
    <div className="space-y-2" data-testid="custom-request-photo">
      <p className="text-sm font-medium text-text">{t("photo")}</p>
      {value ? (
        <div className="flex items-center gap-3">
          <ImageWithFallback src={value} alt={t("photo")} width={THUMB_PX} height={THUMB_PX} optimizeWidth={THUMB_PX} className="w-24 h-24 rounded-lg object-cover" />
          <Button type="button" variant="outlined" size="sm" onClick={() => onChange("")} data-testid="custom-request-photo-remove">{t("photo_remove")}</Button>
        </div>
      ) : (
        <label className="inline-flex items-center gap-2 text-sm text-primary font-semibold cursor-pointer rounded focus-within:ring-2 focus-within:ring-primary" aria-busy={busy || undefined}>
          {/* REUSES: components/ProductsSection.jsx:1124 — sr-only input, ring on focus-within (MEH-2033). */}
          {busy && <ButtonSpinner />}
          {t("photo_add")}
          <input type="file" accept="image/*" className="sr-only" onChange={upload} disabled={busy} data-testid="custom-request-photo-input" />
        </label>
      )}
      {error && <InlineMessage tone="error">{error}</InlineMessage>}
    </div>
  );
}
