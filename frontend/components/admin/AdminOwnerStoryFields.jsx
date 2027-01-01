// @ts-check
"use client";

/**
 * Module:   AdminOwnerStoryFields
 * Purpose:  The «מאחורי העסק» fields on the admin producer form — the owner's
 *           one-line bio and her photo — for a page an admin builds on the
 *           owner's behalf.
 * Touches:  POST /upload/owner-photo/{producer_id} (admin; saves the URL at
 *           once). The bio and a REMOVED photo travel with the form's own
 *           save (PUT /admin/producers/{id}, POST /admin/producers).
 * Does NOT: edit the owner's dashboard card (dashboard/edit/cards/
 *           OwnerStoryCard.jsx is hers and unchanged) or render the public
 *           OwnerCard.
 * History:  MEH-3338 (creation).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import useImageUpload from "@/lib/image-upload";
import { PERSON_PHOTO_ACCEPT } from "@/lib/upload-limits";
import Textarea from "@/components/ui/Textarea";
import InlineMessage from "@/components/ui/InlineMessage";
// The server's owner_bio cap (limits.py), generated: no copy to keep in sync.
import { OWNER_BIO_MAX } from "@/lib/business-text-limits";
import PhotoField from "@/components/PhotoField";

/**
 * @param {{
 *   producerId?: string | null,
 *   bio: string,
 *   photoUrl: string | null,
 *   onBioChange: (v: string) => void,
 *   onPhotoChange: (v: string | null) => void,
 *   onPhotoStored?: (v: string) => void,
 * }} props
 *   onPhotoStored: a photo that went up, which the server has already stored;
 *   without it an upload is reported as any other change.
 */
export default function AdminOwnerStoryFields({ producerId = null, bio, photoUrl, onBioChange, onPhotoChange, onPhotoStored = onPhotoChange }) {
  const t = useTranslations("admin.producers.form.fields");
  const tOwner = useTranslations("dashboard.producer.owner_story");
  const [error, setError] = useState(/** @type {string | null} */ (null));

  // The photo input shows only once the business exists, so there is an id.
  const { uploading, pick } = useImageUpload({ to: "ownerPhotoOf", arg: producerId, words: { failed: tOwner("upload_error") }, onError: setError });
  /** @param {import("react").ChangeEvent<HTMLInputElement>} e */
  const handleFile = (e) => pick(e, onPhotoStored);

  return (
    <div className="space-y-4" data-testid="admin-owner-story">
      <Textarea
        id="admin-owner-bio"
        label={t("owner_bio")}
        value={bio}
        onChange={(e) => onBioChange(e.target.value)}
        maxLength={OWNER_BIO_MAX}
        rows={3}
        className="resize-y"
        helperText={<span data-testid="admin-owner-bio-count">{bio.length}/{OWNER_BIO_MAX}</span>}
      />

      {producerId && (
        <div>
          <span className="text-sm font-medium block mb-1">{t("owner_photo")}</span>
          <PhotoField
            url={photoUrl} alt={t("owner_photo")} shape="round" previewTestId="admin-owner-photo-preview" accept={PERSON_PHOTO_ACCEPT}
            words={{ add: tOwner("photo_cta"), replace: tOwner("photo_replace_cta"), busy: tOwner("uploading"), remove: t("owner_photo_remove") }}
            onPick={handleFile} onRemove={() => onPhotoChange(null)} busy={uploading} data-testid="admin-owner-photo-input"
          />
          {error && <InlineMessage tone="error" className="mt-2">{error}</InlineMessage>}
        </div>
      )}
    </div>
  );
}
