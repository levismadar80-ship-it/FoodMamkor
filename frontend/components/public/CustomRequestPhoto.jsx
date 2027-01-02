// @ts-check
"use client";
/**
 * Module:   CustomRequestPhoto
 * Purpose:  The optional photo of a custom request. A signed-in buyer gets the
 *           site's photo tiles (ReviewPhotoPicker, one photo); a guest one link
 *           that says to sign in first (onSignIn), because the route takes only
 *           the buyer's own upload.
 * Does NOT: upload or draw the tiles (ReviewPhotoPicker), check the file (POST
 *           /upload/person-photo/orders does, by its first bytes) or decide who
 *           may attach (product_order_custom._check_image).
 * Related:  components/public/CustomRequestSheet.jsx · components/ReviewPhotoPicker.jsx
 * History:  MEH-4389 step 2ד (creation); Sapir 07/12: the photo is clear for
 *           every buyer, guests included; Sapir 1/1/2027: one link for a guest,
 *           and the shared picker in place of a copy (MEH-4821).
 */

import { useTranslations } from "next-intl";
import { Camera } from "@phosphor-icons/react";

import Button from "@/components/ui/Button";
import ReviewPhotoPicker from "@/components/ReviewPhotoPicker";

/**
 * @param {{ signedIn: boolean, value: string, onChange: (url: string) => void, onSignIn: () => void, onBusy?: (busy: boolean) => void }} props
 *   onSignIn: a guest tapped the link (the sheet keeps her draft and sends her to sign in).
 *   onBusy: a photo is still going up, so the form waits with its send.
 */
export default function CustomRequestPhoto({ signedIn, value, onChange, onSignIn, onBusy }) {
  const t = useTranslations("producer.detail.custom_request");
  if (!signedIn) {
    return (
      <div data-testid="custom-request-photo">
        <Button type="button" variant="text" leadingIcon={<Camera size={20} aria-hidden="true" />} onClick={onSignIn} className="-ms-[min(1.25rem,7.5vw)] text-start text-link" data-testid="custom-request-photo-signin">{t("photo_login")}</Button>
      </div>
    );
  }
  const photos = value ? [value] : [];
  return (
    <fieldset data-testid="custom-request-photo">
      <legend className="mb-2 text-sm font-medium text-text">{t("photo")}</legend>
      <ReviewPhotoPicker
        kind="order"
        max={1}
        hint=""
        value={photos}
        onChange={(next) => onChange((typeof next === "function" ? next(photos) : next)[0] ?? "")}
        onBusy={onBusy}
      />
    </fieldset>
  );
}
