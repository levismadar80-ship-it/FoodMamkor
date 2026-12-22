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
 * Related:  components/MenuReviewRow.jsx · components/dashboard/
 *           PackagingStampField.jsx (the same upload in the product form).
 * History:  MEH-4590 (creation).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import Image from "next/image";
import api from "@/lib/api";
import { MAX_UPLOAD_BYTES } from "@/lib/upload-limits";
import { prepareUpload } from "@/lib/prepare-upload";
import { detailToMessage } from "@/lib/errors";
import { optimizeCloudinary } from "@/lib/cloudinary";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

/**
 * The uploaded photo's URL. Throws `{ key }` (a `settings.products.errors`
 * key) for a file the server would refuse, before it is sent.
 * @param {File} picked @returns {Promise<string>}
 */
async function uploadPhoto(picked) {
  const file = await prepareUpload(picked);
  if (!ALLOWED_TYPES.includes(file.type)) throw { key: "upload_type" };
  if (file.size > MAX_UPLOAD_BYTES) throw { key: "upload_size" };
  const body = new FormData();
  body.append("file", file);
  const res = await api.post("/upload/image", body);
  return res.data.url;
}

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
      onChange({ image_url: await uploadPhoto(picked), uploading: false });
    } catch (err) {
      const { key, response } = /** @type {any} */ (err) ?? {};
      setError((!key && detailToMessage(response?.data?.detail)) || t(`errors.${key ?? "upload_failed_fallback"}`));
      onChange({ uploading: false });
    }
  };

  return (
    <div data-testid="menu-row-photo">
      <div className="flex items-center gap-3">
        {url && (
          <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-sm border border-border">
            <Image src={optimizeCloudinary(url, { width: 320 })} alt={name} fill className="object-cover" sizes="48px" />
          </div>
        )}
        {/* MEH-2033: sr-only (not hidden) keeps the input in the tab order. */}
        <label className="inline-flex min-h-touch cursor-pointer items-center rounded text-sm text-primary underline decoration-primary/35 decoration-[1.5px] underline-offset-[5px] hover:decoration-current focus-within:ring-2 focus-within:ring-primary">
          {action}
          <input type="file" accept="image/*" className="sr-only" aria-label={`${action}: ${name}`}
            onChange={onPick} disabled={uploading} />
        </label>
        {url && !uploading && (
          <Button type="button" variant="text" size="sm" onClick={() => onChange({ image_url: "" })}>
            {t("form.image_remove")}
          </Button>
        )}
      </div>
      {error && <InlineMessage size="xs" className="mt-1">{error}</InlineMessage>}
    </div>
  );
}
