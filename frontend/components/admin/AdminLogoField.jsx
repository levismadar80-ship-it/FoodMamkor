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
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import { photoFile } from "@/lib/extension-import";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import { optimizeCloudinary } from "@/lib/cloudinary"; // MEH-4190

/**
 * @param {{ url: string | null, onChange: (v: string | null) => void,
 *   candidate?: string | null }} props
 *   candidate — a JPEG data URL from the extension (the profile picture),
 *   uploaded once when the form has no logo yet.
 */
export default function AdminLogoField({ url, onChange, candidate = null }) {
  const t = useTranslations("dashboard.producer.logo");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const usedCandidate = useRef(/** @type {string | null} */ (null));

  /** @param {File} file */
  const send = async (file) => {
    const fd = new FormData();
    fd.append("file", file);
    const r = await api.post("/upload/image", fd);
    onChange(r.data.url);
  };
  /** @param {unknown} err */
  const fail = (err) =>
    setError(detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || t("upload_error"));

  // The extension's profile picture: uploaded once, and only into an empty
  // field. All state is set after the upload answers, not in the effect body.
  useEffect(() => {
    if (!candidate || url || usedCandidate.current === candidate) return;
    usedCandidate.current = candidate;
    Promise.resolve()
      .then(() => {
        setBusy(true); // «מעלה את הלוגו…» while it goes up
        return send(photoFile(candidate, "logo.jpg"));
      })
      .catch(fail)
      .finally(() => setBusy(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per candidate
  }, [candidate, url]);

  /** @param {import("react").ChangeEvent<HTMLInputElement>} e */
  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      await send(file);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mb-4 pb-4 border-b border-border" data-testid="admin-logo-field">
      <div className="flex items-baseline gap-2">
        <span className="text-sm font-medium">{t("label")}</span>
        <span className="text-2xs text-fg-muted">{t("where")}</span>
      </div>
      <p className="text-2xs text-fg-muted mb-2">{t("hint")}</p>
      <div className="flex items-center gap-3">
        {url && (
          /* raw img, as LogoCard: an uploaded preview that may be the local
             /placeholder-image.png fallback; admin chrome, 64px. */
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={optimizeCloudinary(url, { width: 320 })}
            alt={t("label")}
            className="w-16 h-16 rounded-full object-contain bg-surface border border-border"
            data-testid="admin-logo-preview"
          />
        )}
        <label className="inline-flex rounded-full focus-within:ring-2 focus-within:ring-primary">
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={handleFile}
            disabled={busy}
            data-testid="admin-logo-input"
          />
          <span className="inline-flex items-center min-h-touch md:min-h-0 cursor-pointer whitespace-nowrap rounded-full border border-border px-4 py-2 text-sm">
            {busy ? t("uploading") : url ? t("replace_cta") : t("cta")}
          </span>
        </label>
        {url && !busy && (
          <Button variant="text" size="sm" type="button" className="whitespace-nowrap" onClick={() => onChange(null)} data-testid="admin-logo-remove">
            {t("remove_cta")}
          </Button>
        )}
      </div>
      {error && <InlineMessage tone="error" className="mt-2">{error}</InlineMessage>}
    </div>
  );
}
