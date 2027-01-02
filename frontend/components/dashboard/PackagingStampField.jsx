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
import { CheckCircle, Clock, WarningCircle } from "@phosphor-icons/react";
import useImageUpload from "@/lib/image-upload";
import AiNotice from "@/components/AiNotice";
import Input from "@/components/ui/Input";
import InlineMessage from "@/components/ui/InlineMessage";
import SHARED from "@/lib/server-form-constants.json";
import PhotoField from "@/components/PhotoField";

// MEH-4467: a check mark stood beside «not approved» too, and an approved stamp
// said nothing, so its owner could not tell it was on the product's page.
/** @type {Record<string, typeof Clock>} */
const STATUS_ICON = { pending: Clock, approved: CheckCircle, rejected: WarningCircle };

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
  const [error, setError] = useState("");
  const helpId = `${idPrefix}-stamp-help`;
  // The stored status says nothing about an edit not yet saved.
  const status = form.packaging_stamp_status;
  const StatusIcon = STATUS_ICON[status];

  const { uploading, pick } = useImageUpload({
    words: { failed: tErr("upload_failed_fallback"), type: tErr("upload_type"), size: tErr("upload_size") },
    onError: (m) => setError(m ?? ""),
  });
  /** @param {import("react").ChangeEvent<HTMLInputElement>} e */
  const onUpload = (e) =>
    pick(e, (url) => set({ packaging_stamp_url: url, packaging_stamp_status: null }));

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
      <div className="mt-2">
        <PhotoField
          url={form.packaging_stamp_url} alt={tFacts("packaging_stamp_photo_alt")} shape="tile" contain
          words={{ add: tForm("stamp_upload_cta"), replace: tForm("image_replace"), busy: tForm("image_uploading"), remove: tForm("image_remove") }}
          onPick={onUpload} onRemove={() => set({ packaging_stamp_url: "", packaging_stamp_status: null })} busy={uploading}
          data-testid="product-stamp-upload" removeTestId="product-stamp-remove"
        />
      </div>
      {StatusIcon && (
        <p className="mt-1 flex items-start gap-1 text-xs text-fg-muted" data-testid={`product-stamp-status-${status}`}>
          <StatusIcon size={14} aria-hidden="true" className="mt-px shrink-0" />
          {tForm(`stamp_status_${status}`)}
        </p>
      )}
      {error && <InlineMessage size="xs" className="mt-1">{error}</InlineMessage>}
    </div>
  );
}
