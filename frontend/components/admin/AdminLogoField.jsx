// @ts-check
"use client";

/**
 * Module:   AdminLogoField
 * Purpose:  The business's logo on the admin producer form (create and edit),
 *           for a page the admin builds on the owner's behalf: upload, show,
 *           replace, remove. On a draft opened by the «הוסף למהמקור»
 *           extension it puts the Instagram profile picture in as the logo;
 *           the admin removes it when it is a person's photo, not a logo.
 * Touches:  POST /upload/image. The URL is saved with the form's own save
 *           (POST /admin/producers, PUT /admin/producers/{id}).
 * Does NOT: edit the owner's dashboard card (dashboard/edit/cards/LogoCard.jsx
 *           saves on upload, through PUT /producers/me); fetch the profile
 *           picture (extensions/add-to-mehamakor/background.js does).
 * Related:  components/admin/ProducerForm.jsx · lib/extension-import.js
 *           (askForPhotos hands over `logo`).
 * History:  MEH-3611 (admin half, 02/12/2026: 192 of 198 businesses had no
 *           logo, because only the owner could add one).
 */

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import useImageUpload, { sendImage, uploadErrorMessage } from "@/lib/image-upload";
import { photoFile } from "@/lib/extension-import";
import InlineMessage from "@/components/ui/InlineMessage";
import PhotoField from "@/components/PhotoField";

/**
 * @param {{ url: string | null, onChange: (v: string | null) => void,
 *   candidate?: string | null }} props
 *   candidate — a JPEG data URL from the extension (the profile picture),
 *   uploaded once when the form has no logo yet.
 */
export default function AdminLogoField({ url, onChange, candidate = null }) {
  const t = useTranslations("dashboard.producer.logo");
  const [candidateBusy, setCandidateBusy] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const usedCandidate = useRef(/** @type {string | null} */ (null));

  const words = { failed: t("upload_error") };
  const { uploading, pick } = useImageUpload({ words, onError: setError });
  const busy = uploading || candidateBusy;

  // The extension's profile picture: uploaded once, and only into an empty
  // field. All state is set after the upload answers, not in the effect body.
  useEffect(() => {
    if (!candidate || url || usedCandidate.current === candidate) return;
    usedCandidate.current = candidate;
    Promise.resolve()
      .then(() => {
        setCandidateBusy(true); // «מעלה את הלוגו…» while it goes up
        return sendImage(photoFile(candidate, "logo.jpg"));
      })
      .then(onChange)
      .catch((err) => setError(uploadErrorMessage(err, words)))
      .finally(() => setCandidateBusy(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per candidate
  }, [candidate, url]);

  /** @param {import("react").ChangeEvent<HTMLInputElement>} e */
  const handleFile = (e) => pick(e, (url) => onChange(url));

  return (
    <div className="mb-4 pb-4 border-b border-border" data-testid="admin-logo-field">
      <div className="flex items-baseline gap-2">
        <span className="text-sm font-medium">{t("label")}</span>
        <span className="text-xs text-fg-muted">{t("where")}</span>
      </div>
      <p className="text-xs text-fg-muted mb-2">{t("hint")}</p>
      <PhotoField
        url={url} alt={t("label")} shape="round" contain
        words={{ add: t("cta"), replace: t("replace_cta"), busy: t("uploading"), remove: t("remove_cta") }}
        onPick={handleFile} onRemove={() => onChange(null)} busy={busy}
        data-testid="admin-logo-input" previewTestId="admin-logo-preview" removeTestId="admin-logo-remove"
      />
      {error && <InlineMessage tone="error" className="mt-2">{error}</InlineMessage>}
    </div>
  );
}
