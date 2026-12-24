// @ts-check
"use client";

/**
 * Module:   use-guest-heart
 * Purpose:  The signed-out half of a business heart, shared by CardHeart and
 *           FavoriteButton: whether this browser saved it, and the tap
 *           (MEH-4785). A guest save never reaches the API.
 */
import { useCallback } from "react";
import { HeartStraight } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import {
  addGuestFavorite,
  forgetGuestFavorites,
  isGuestFavorite,
  takeSignInHint,
} from "@/lib/guest-favorites";
import { cancelFavoriteOnLogin, enqueueFavoriteOnLogin } from "@/lib/post-login-action";
import { loginLinkBackHere } from "@/lib/safe-redirect";
import { playSaveBloom } from "@/lib/save-bloom";
import { showToast } from "@/lib/toast";
import { useStoredValue } from "@/lib/use-client-store";

const TOAST_ID = "guest-favorite";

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
  const read = useCallback(() => isGuestFavorite(producerId), [producerId]);
  const saved = useStoredValue(read, false);

  /** @param {any} [heart] the button, for the seeds */
  const toggle = (heart) => {
    if (isGuestFavorite(producerId)) {
      forgetGuestFavorites([producerId]);
      showToast.success(tButton("removed_toast"), { id: TOAST_ID });
      return true;
    }
    if (!addGuestFavorite(producerId)) {
      enqueueFavoriteOnLogin(String(producerId));
      return false;
    }
    playSaveBloom(heart);
    const hint = takeSignInHint();
    showToast.success(hint ? tGuest("sign_in_hint") : tButton("saved_toast"), {
      id: TOAST_ID,
      icon: <HeartStraight size={18} weight="fill" />,
      duration: hint ? 8000 : 4000,
      action: hint
        ? { label: tLogin("login_cta"), href: loginLinkBackHere() }
        : { label: tGuest("see_list"), href: "/favorites" },
    });
    return true;
  };

  const dismiss = () => cancelFavoriteOnLogin(String(producerId));

  return { saved, toggle, dismiss };
}
