// @ts-check
"use client";
/**
 * Module:   CustomRequestPhoto
 * Purpose:  The optional photo of a custom request («תמונה לדוגמה»). Every
 *           buyer sees the same «צירוף תמונה» button. A signed-in buyer
 *           uploads with it; a guest's tap sends her to sign in (onSignIn),
 *           because the route takes only the buyer's own upload, and a line
 *           under it says so.
 * Does NOT: check the file (POST /upload/person-photo/orders does, by its first bytes) or
 *           decide who may attach (product_order_custom._check_image).
 * Related:  components/public/CustomRequestSheet.jsx
 * History:  MEH-4389 step 2ד (creation); Sapir 07/12: the photo is a clear
 *           button for every buyer, guests included.
 */

import { useState } from "react";
import { useTranslations } from "next-intl";

import { PERSON_PHOTO_ACCEPT } from "@/lib/upload-limits";
import Button, { buttonLook } from "@/components/ui/Button";
import { Camera } from "@phosphor-icons/react";
import InlineMessage from "@/components/ui/InlineMessage";
import SmallTitle from "@/components/ui/SmallTitle";
import ButtonSpinner from "@/components/ButtonSpinner";
import SlowLoadingWatch from "@/components/ui/SlowLoadingWatch";
import useImageUpload from "@/lib/image-upload";
import ImageWithFallback from "@/components/ImageWithFallback";

const THUMB_PX = 96;

/**
 * @param {{ signedIn: boolean, value: string, onChange: (url: string) => void, onSignIn: () => void }} props
 *   onSignIn: a guest tapped «צירוף תמונה» (the sheet keeps her draft and sends her to sign in).
 */
export default function CustomRequestPhoto({ signedIn, value, onChange, onSignIn }) {
  const t = useTranslations("producer.detail.custom_request");
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const { uploading: busy, pick } = useImageUpload({ to: "orderPhoto", words: { failed: t("photo_failed") }, onError: setError });
  const icon = <Camera size={20} aria-hidden="true" />;
  if (!signedIn) {
    return (
      <div className="space-y-2" data-testid="custom-request-photo">
        <SmallTitle>{t("photo")}</SmallTitle>
        <Button type="button" variant="outlined" leadingIcon={icon} onClick={onSignIn} aria-describedby="custom-request-photo-login" data-testid="custom-request-photo-signin">{t("photo_add")}</Button>
        <p id="custom-request-photo-login" className="text-xs text-fg-muted" data-testid="custom-request-photo-login">{t("photo_login")}</p>
      </div>
    );
  }

  const upload = (/** @type {any} */ e) => pick(e, onChange);

  return (
    <div className="space-y-2" data-testid="custom-request-photo">
      <SmallTitle>{t("photo")}</SmallTitle>
      {value ? (
        <div className="flex flex-wrap items-center gap-3">
          <ImageWithFallback src={value} alt={t("photo")} width={THUMB_PX} height={THUMB_PX} optimizeWidth={THUMB_PX} className="w-24 h-24 rounded-lg object-cover" />
          <Button type="button" variant="outlined" size="sm" onClick={() => onChange("")} data-testid="custom-request-photo-remove">{t("photo_remove")}</Button>
        </div>
      ) : (
        <label className={`${buttonLook("outlined")} cursor-pointer focus-within:ring-2 focus-within:ring-primary`} aria-busy={busy || undefined} data-testid="custom-request-photo-add">
          {/* REUSES: components/ProductsSection.jsx:1124 — sr-only input, ring on focus-within (MEH-2033); the pill look of ui/Button. */}
          {busy ? <><ButtonSpinner /><SlowLoadingWatch kind="action" /></> : icon}
          {t("photo_add")}
          <input type="file" accept={PERSON_PHOTO_ACCEPT} className="sr-only" onChange={upload} disabled={busy} data-testid="custom-request-photo-input" />
        </label>
      )}
      {error && <InlineMessage tone="error">{error}</InlineMessage>}
    </div>
  );
}
