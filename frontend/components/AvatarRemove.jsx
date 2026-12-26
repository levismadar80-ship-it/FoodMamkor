// @ts-check
"use client";

/**
 * Module:   AvatarRemove
 * Purpose:  «הסרת תמונת הפרופיל» under the profile photo on /settings: asks once
 *           (the stored file is deleted), then the circle goes back to the
 *           first letter of the name.
 * Touches:  PATCH /users/me { avatar_url: null }, through updateProfile.
 * Does NOT: upload or replace the photo (settings/page.jsx, POST
 *           /upload/avatar), or decide when to show: the page renders it only
 *           while there is a photo.
 * Related:  components/ui/Avatar.jsx
 * History:  MEH-4856 (creation: a photo could be replaced but not removed).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/lib/auth-context";
import { formErrorMessage } from "@/lib/errors";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";

/**
 * @param {{ onNote: (note: { text: string, failed: boolean } | null) => void, disabled?: boolean }} props
 *   onNote — says what happened where the page says it for an upload.
 */
export default function AvatarRemove({ onNote, disabled = false }) {
  const t = useTranslations("settings.profile");
  const tError = useTranslations("error");
  const tShared = useTranslations("settings.security.common");
  const { updateProfile } = /** @type {any} */ (useAuth());
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    setBusy(true);
    onNote(null);
    try {
      await updateProfile({ avatar_url: null });
      onNote({ text: t("avatar_removed_msg"), failed: false });
    } catch (err) {
      setAsking(false);
      onNote({ text: formErrorMessage(err, tError, t("avatar_remove_error")), failed: true });
    } finally {
      setBusy(false);
    }
  };

  if (!asking) {
    return (
      <Button
        type="button"
        variant="text"
        size="sm"
        className="-ms-3"
        disabled={disabled}
        onClick={() => {
          onNote(null);
          setAsking(true);
        }}
        data-testid="avatar-remove"
      >
        {t("avatar_remove")}
      </Button>
    );
  }
  return (
    <div className="mt-2 space-y-2">
      <p className="text-sm">{t("avatar_remove_confirm")}</p>
      <ActionRow>
        <Button type="button" variant="danger" size="sm" onClick={remove} busy={busy} data-testid="avatar-remove-yes">
          {t("avatar_remove_yes")}
        </Button>
        <Button type="button" variant="outlined" size="sm" onClick={() => setAsking(false)} disabled={busy}>
          {tShared("cancel")}
        </Button>
      </ActionRow>
    </div>
  );
}
