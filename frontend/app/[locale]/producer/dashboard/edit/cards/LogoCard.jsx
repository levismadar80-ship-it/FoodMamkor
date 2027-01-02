"use client";
// @ts-check

/**
 * Module:   producer/dashboard/edit/cards/LogoCard
 * Purpose:  The business's logo (MEH-3611): upload, replace, remove. It shows
 *           beside the business name on the business page and the bag page.
 * Touches:  POST /upload/image (the uploader's own Cloudinary folder), then
 *           PUT /producers/me { logo_url } — saved on upload, no Save click
 *           (the ImagesCard MEH-1236 "upload ≠ save" lesson).
 * Does NOT: count toward the gallery cap — the cap lives in PUT /producers/me
 *           and reads `images` only (MAX_GALLERY_IMAGES, backend/app/limits.py).
 * History:  MEH-3611 (creation)
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Warning } from "@phosphor-icons/react";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import useImageUpload from "@/lib/image-upload";
import { useSeen } from "@/lib/use-seen";
import InlineMessage from "@/components/ui/InlineMessage";
import PhotoField from "@/components/PhotoField";
import { uiNames } from "@/components/ui/UiNames";

/** @param {{ profile: any, onSave: (patch: object) => void }} props */
export function LogoCard({ profile, onSave }) {
  const t = useTranslations("dashboard.producer.logo");
  const seen = useSeen(profile); // MEH-3625
  const [logoUrl, setLogoUrl] = useState(profile.logo_url || "");
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState("");

  const persist = async (next) => {
    const payload = { logo_url: next };
    seen.saved(payload, await api.put("/producers/me", seen.add(payload)));
    setLogoUrl(next || "");
    onSave({ logo_url: next });
  };

  const { uploading, pick } = useImageUpload({ words: { failed: t("upload_error") }, onError: (m) => setError(m ?? "") });
  const upload = (e) =>
    pick(e, async (url) => {
      try {
        await persist(url);
      } catch (error_) {
        setError(detailToMessage(error_?.response?.data?.detail) || t("save_error"));
      }
    });

  const remove = async () => {
    setError("");
    setRemoving(true);
    try {
      await persist(null);
    } catch (error_) {
      setError(detailToMessage(error_?.response?.data?.detail) || t("save_error"));
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className="space-y-1.5 pb-4 mb-4 border-b border-border" data-testid="logo-card">
      <div className="flex items-baseline gap-2">
        <span className="text-sm font-medium">{t("label")}</span>
        <span className="text-xs text-fg-muted">{t("where")}</span>
      </div>
      <PhotoField
        url={logoUrl} alt={t("label")} shape="round" contain
        words={{ add: t("cta"), replace: t("replace_cta"), busy: t("uploading"), remove: t("remove_cta") }}
        onPick={upload} onRemove={remove} busy={uploading} disabled={removing}
        data-testid="logo-input" previewTestId="logo-preview" removeTestId="logo-remove"
      />
      <p className="text-xs text-fg-muted">{t("hint")}</p>
      {error && (
        <InlineMessage size="xs" className="flex items-start gap-1.5">
          <Warning size={16} weight="fill" aria-hidden="true" className="shrink-0 mt-px" />
          {uiNames(error)}
        </InlineMessage>
      )}
    </div>
  );
}
