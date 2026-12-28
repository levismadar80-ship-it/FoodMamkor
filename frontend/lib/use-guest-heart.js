// @ts-check
"use client";

/**
 * Module:   use-guest-heart
 * Purpose:  The signed-out half of a business heart, shared by CardHeart and
 *           FavoriteButton: whether this browser saved it, and the tap
 *           (MEH-4785). A guest save never reaches the API.
 */
import { useCallback } from "react";
import { useTranslations } from "next-intl";
import {
  addGuestFavorite,
  forgetGuestFavorites,
  getGuestFavoriteIds,
  isGuestFavorite,
  putGuestFavoriteBack,
  takeSignInHint,
} from "@/lib/guest-favorites";
import { cancelFavoriteOnLogin, enqueueFavoriteOnLogin } from "@/lib/post-login-action";
import { loginLinkBackHere } from "@/lib/safe-redirect";
import { playSaveBloom } from "@/lib/save-bloom";
import { useHeartSave } from "@/lib/use-heart-save";
import { useStoredValue } from "@/lib/use-client-store";

/**
 * @param {string | number} producerId
 * @returns {{ saved: boolean, toggle: (heart?: any) => boolean, dismiss: () => void }}
 *   toggle returns false when the browser kept nothing: the caller asks to sign
 *   in, and the business is saved right after. dismiss: she closed that dialog.
 */
export function useGuestHeart(producerId) {
  const tButton = useTranslations("favorites.button");
  const tGuest = useTranslations("favorites.guest");
  const tLogin = useTranslations("modals.login_prompt");
  const say = useHeartSave();
  const read = useCallback(() => isGuestFavorite(producerId), [producerId]);
  const saved = useStoredValue(read, false);

  /** @param {any} [heart] the button, for the seeds */
  const toggle = (heart) => {
    if (isGuestFavorite(producerId)) {
      const place = getGuestFavoriteIds().indexOf(String(producerId));
      forgetGuestFavorites([producerId]);
      say.removed(() => putGuestFavoriteBack(producerId, place));
      return true;
    }
    if (!addGuestFavorite(producerId)) {
      enqueueFavoriteOnLogin(String(producerId));
      return false;
    }
    playSaveBloom(heart);
    // Updates need an account, so a guest is not told about them.
    if (takeSignInHint()) say.saved(tGuest("sign_in_hint"), { label: tLogin("login_cta"), href: loginLinkBackHere() });
    else say.saved(tButton("saved_toast"));
    return true;
  };

  const dismiss = () => cancelFavoriteOnLogin(String(producerId));

  return { saved, toggle, dismiss };
}
