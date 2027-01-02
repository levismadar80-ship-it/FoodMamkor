// @ts-check
"use client";

/**
 * Module:   MenuRowPhoto
 * Purpose:  The owner's own photo of one product, attached on the menu review
 *           screen (MEH-4590): a photo inside a catalog screenshot is too
 *           small to use, so the original goes here, one per row.
 * Touches:  POST /upload/image; the URL goes out with the publish, which
 *           refuses a photo another account uploaded (MEH-3247).
 * Does NOT: crop anything from the screenshot, or require a photo: a row
 *           without one becomes a product without a photo.
 * Related:  components/MenuReviewRow.jsx · 
 *           lib/image-upload.js (the upload itself).
 * History:  MEH-4590 (creation).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import InlineMessage from "@/components/ui/InlineMessage";
import { sendCheckedImage, uploadErrorMessage } from "@/lib/image-upload";
import PhotoField from "@/components/PhotoField";

/**
 * @param {{ name: string, url: string, uploading: boolean,
 *   onChange: (patch: { image_url?: string, uploading?: boolean }) => void }} props
 */
export default function MenuRowPhoto({ name, url, uploading, onChange }) {
  const t = useTranslations("settings.products");
  const [error, setError] = useState("");
  const action = t(uploading ? "form.image_uploading" : url ? "form.image_replace" : "form.image_upload_cta");

  const onPick = async (/** @type {import("react").ChangeEvent<HTMLInputElement>} */ e) => {
    const picked = e.target.files?.[0];
    e.target.value = "";
    if (!picked) return;
    setError("");
    onChange({ uploading: true });
    try {
      onChange({ image_url: await sendCheckedImage(picked), uploading: false });
    } catch (err) {
      setError(uploadErrorMessage(err, { failed: t("errors.upload_failed_fallback"), type: t("errors.upload_type"), size: t("errors.upload_size") }));
      onChange({ uploading: false });
    }
  };

  return (
    <div data-testid="menu-row-photo">
      <PhotoField
        url={url} alt={name} shape="row"
        words={{ add: t("form.image_upload_cta"), replace: t("form.image_replace"), busy: t("form.image_uploading"), remove: t("form.image_remove") }}
        onPick={onPick} onRemove={() => onChange({ image_url: "" })} busy={uploading}
        aria-label={`${action}: ${name}`}
      />
      {error && <InlineMessage size="xs" className="mt-1">{error}</InlineMessage>}
    </div>
  );
}
