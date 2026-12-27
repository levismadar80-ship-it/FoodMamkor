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

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/lib/auth-context";
import { formErrorMessage } from "@/lib/errors";
import { useFocusWhenLost } from "@/lib/use-focus-when-lost";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";

/**
 * @param {{
 *   onNote: (note: { text: string, failed: boolean } | null) => void,
 *   onBusy: (busy: boolean) => void,
 *   onRemoved: () => void,
 *   disabled?: boolean,
 * }} props
 *   onNote — says what happened where the page says it for an upload.
 *   onBusy / disabled — an upload and a removal write the same stored file, so
 *   one waits for the other.
 */
export default function AvatarRemove({ onNote, onBusy, onRemoved, disabled = false }) {
  const t = useTranslations("settings.profile");
  const tError = useTranslations("error");
  const tShared = useTranslations("settings.security.common");
  const { updateProfile } = /** @type {any} */ (useAuth());
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const box = useRef(/** @type {HTMLDivElement | null} */ (null));
  const focusNext = useFocusWhenLost(box);

  const remove = async () => {
    setBusy(true);
    onBusy(true);
    onNote(null);
    try {
      await updateProfile({ avatar_url: null });
      onRemoved();
      onNote({ text: t("avatar_removed_msg"), failed: false });
    } catch (err) {
      focusNext("open");
      setAsking(false);
      onNote({ text: formErrorMessage(err, tError, t("avatar_remove_error")), failed: true });
    } finally {
      setBusy(false);
      onBusy(false);
    }
  };

  if (!asking) {
    return (
      <div ref={box}>
        <Button
          type="button"
          variant="text"
          size="sm"
          className="-ms-3"
          disabled={disabled}
          onClick={() => {
            onNote(null);
            focusNext("cancel");
            setAsking(true);
          }}
          data-focus="open"
          data-testid="avatar-remove"
        >
          {t("avatar_remove")}
        </Button>
      </div>
    );
  }
  return (
    <div ref={box} className="mt-2 space-y-2">
      <p className="text-sm">{t("avatar_remove_confirm")}</p>
      <ActionRow>
        <Button type="button" variant="danger" size="sm" onClick={remove} busy={busy} disabled={disabled} data-testid="avatar-remove-yes">
          {t("avatar_remove_yes")}
        </Button>
        <Button
          type="button"
          variant="outlined"
          size="sm"
          onClick={() => {
            focusNext("open");
            setAsking(false);
          }}
          disabled={busy}
          data-focus="cancel"
        >
          {tShared("cancel")}
        </Button>
      </ActionRow>
    </div>
  );
}
