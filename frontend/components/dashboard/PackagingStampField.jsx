// @ts-check
"use client";
/**
 * Module:   PackagingStampField
 * Purpose:  «השגחה על האריזה» in the owner's product form (MEH-4254): the
 *           supervising body as printed on the package, a photo of the stamp,
 *           and where its review stands («בבדיקה» / «לא אושר»).
 * Does NOT: decide the review status (backend services/packaging_stamp.py) or
 *           say «כשר» — the business's kashrut badge is a different thing
 *           (ADR-022). The public line is ProductStampLine.
 * Related:  components/dashboard/ProductMoreFields.jsx (mount),
 *           components/ProductsSection.jsx (stampPayload in the add/edit body).
 * History:  MEH-4254 (creation).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import Image from "next/image";
import { SealCheck } from "@phosphor-icons/react";
import api from "@/lib/api";
import { MAX_UPLOAD_BYTES } from "@/lib/upload-limits";
import { prepareUpload } from "@/lib/prepare-upload";
import { detailToMessage } from "@/lib/errors";
import Button from "@/components/ui/Button";
import AiNotice from "@/components/AiNotice";
import Input from "@/components/ui/Input";
import InlineMessage from "@/components/ui/InlineMessage";
import SHARED from "@/lib/server-constants.json";
import { optimizeCloudinary } from "@/lib/cloudinary"; // MEH-4190

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"]; // as errors.upload_type says
const SUPERVISOR_MAX = SHARED.field_max.ProductCreate.packaging_supervisor;

/**
 * The two stamp fields of the add / edit body: blank → null, so clearing
 * either takes the stamp off the page (the backend resets the review).
 * @param {Record<string, any>} f
 */
export function stampPayload(f) {
  return {
    packaging_supervisor: (f.packaging_supervisor || "").trim() || null,
    packaging_stamp_url: f.packaging_stamp_url || null,
  };
}

/**
 * One owner photo to Cloudinary; its URL. Throws `{ key }` (a
 * `settings.products.errors` key) for a file the server would refuse, before
 * it is sent. MEH-4590: the menu import's row photo uses it too.
 * @param {File} picked @returns {Promise<string>}
 */
export async function uploadPhoto(picked) {
  const file = await prepareUpload(picked); // MEH-3400: shrink a camera photo first
  if (!ALLOWED_TYPES.includes(file.type)) throw { key: "upload_type" };
  if (file.size > MAX_UPLOAD_BYTES) throw { key: "upload_size" };
  const fd = new FormData();
  fd.append("file", file);
  const r = await api.post("/upload/image", fd, { headers: { "Content-Type": "multipart/form-data" } });
  return r.data.url;
}

/**
 * What to tell the owner when `uploadPhoto` failed.
 * @param {any} err @param {(k: string) => string} tErr
 */
export function uploadPhotoError(err, tErr) {
  return (!err?.key && detailToMessage(err?.response?.data?.detail)) || tErr(err?.key ?? "upload_failed_fallback");
}

/** @param {Record<string, any>} f */
export function hasStamp(f) {
  return Boolean((f.packaging_supervisor || "").trim() || f.packaging_stamp_url);
}

/**
 * @param {{ idPrefix: string, form: Record<string, any>, set: (p: Record<string, any>) => void,
 *   tForm: (k: string) => string, tErr: (k: string) => string }} props
 */
export default function PackagingStampField({ idPrefix, form, set, tForm, tErr }) {
  const tFacts = useTranslations("producer.detail.sections.products.facts");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const helpId = `${idPrefix}-stamp-help`;
  // The stored status says nothing about an edit not yet saved.
  const status = form.packaging_stamp_status;

  /** @param {import("react").ChangeEvent<HTMLInputElement>} e */
  const onUpload = async (e) => {
    const picked = e.target.files?.[0];
    e.target.value = "";
    if (!picked) return;
    setUploading(true);
    setError("");
    try {
      set({ packaging_stamp_url: await uploadPhoto(picked), packaging_stamp_status: null });
    } catch (err) {
      setError(uploadPhotoError(err, tErr));
    } finally {
      setUploading(false);
    }
  };

  return (
    <div data-testid="product-stamp-field">
      <Input
        id={`${idPrefix}-stamp`}
        data-testid="product-stamp-input"
        label={tForm("stamp_label")}
        aria-describedby={helpId}
        maxLength={SUPERVISOR_MAX}
        value={form.packaging_supervisor || ""}
        placeholder={tForm("stamp_placeholder")}
        onChange={(e) => set({ packaging_supervisor: e.target.value, packaging_stamp_status: null })}
      />
      <p id={helpId} className="mt-1 text-xs text-fg-muted">{tForm("stamp_help")}</p>
      <AiNotice kind="stamp" testId="stamp-ai-notice" />
      <div className="mt-2 flex items-center gap-3">
        {form.packaging_stamp_url && (
          <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-sm border border-border">
            <Image src={optimizeCloudinary(form.packaging_stamp_url, { width: 320 })} alt={tFacts("packaging_stamp_photo_alt")} fill className="object-cover" sizes="48px" />
          </div>
        )}
        {/* MEH-2033: sr-only (not hidden) keeps the input in the tab order. */}
        <label className="cursor-pointer rounded text-sm text-primary underline decoration-primary/35 decoration-[1.5px] underline-offset-[5px] hover:decoration-current focus-within:ring-2 focus-within:ring-primary">
          {uploading ? tForm("image_uploading") : form.packaging_stamp_url ? tForm("image_replace") : tForm("stamp_upload_cta")}
          <input type="file" accept="image/*" className="sr-only" data-testid="product-stamp-upload" onChange={onUpload} disabled={uploading} />
        </label>
        {form.packaging_stamp_url && (
          <Button variant="text" size="sm" data-testid="product-stamp-remove"
            onClick={() => set({ packaging_stamp_url: "", packaging_stamp_status: null })}>
            {tForm("image_remove")}
          </Button>
        )}
      </div>
      {(status === "pending" || status === "rejected") && (
        <p className="mt-1 inline-flex items-center gap-1 text-xs text-fg-muted" data-testid={`product-stamp-status-${status}`}>
          <SealCheck size={14} aria-hidden="true" />
          {tForm(`stamp_status_${status}`)}
        </p>
      )}
      {error && <InlineMessage size="xs" className="mt-1">{error}</InlineMessage>}
    </div>
  );
}
