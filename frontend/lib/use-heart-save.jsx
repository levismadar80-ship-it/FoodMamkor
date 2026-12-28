// @ts-check
"use client";

/**
 * Module:   use-heart-save
 * Purpose:  What a person hears after a heart: the one place for all of them
 *           (business card, business page, event / recipe / workshop, and a
 *           guest's heart). Saved: where it is, with the way there. Removed:
 *           «ביטול», which brings a business back with its update settings.
 * Does NOT: call the API (lib/favorite-save.js) or keep a guest's list
 *           (lib/use-guest-heart.js).
 * History:  MEH-3135 (creation: three hand-made copies said «in Favorites»
 *           with no link, and none offered to undo).
 */
import { useMemo } from "react";
import { HeartStraight } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { setFavorite, setSavedItem } from "@/lib/favorite-save";
import { offerUndo } from "@/lib/offer-undo";
import { dismissToast, showToast } from "@/lib/toast";

// One message for every heart: a save replaces the «ביטול» of a removal.
const TOAST_ID = "heart";

/** Saved again some other way: the «ביטול» of its removal has nothing left to do. */
export const dropHeartMessage = () => dismissToast(TOAST_ID);

/** @typedef {(on: boolean) => void} SetHeart */

export function useHeartSave() {
  const t = useTranslations("favorites.button");
  const tCommon = useTranslations("common");
  const tError = useTranslations("error");

  return useMemo(() => {
    /** @param {string} message @param {{ label: string, href: string }} [action] */
    const saved = (message, action = { label: t("see_list"), href: "/favorites" }) =>
      showToast.success(message, { id: TOAST_ID, icon: <HeartStraight size={18} weight="fill" />, action });

    /** @param {() => unknown} undo */
    const removed = (undo) =>
      offerUndo({
        id: TOAST_ID,
        message: t("removed_toast"),
        label: tCommon("undo"),
        failed: t("undo_failed"),
        retry: tError("retry"),
        undo,
      });

    /**
     * @param {(onRemoved: (restore: () => Promise<boolean>) => void) => Promise<"done" | "gone" | "failed">} send
     * @param {string} message @param {boolean} next
     * @param {{ quiet?: boolean, onRestored?: () => void }} options
     */
    const run = async (send, message, next, { quiet = false, onRestored }) => {
      const result = await send((restore) =>
        removed(async () => {
          const back = await restore();
          if (back) onRestored?.();
          return back;
        }));
      if (result === "failed") showToast.error(tError("generic"));
      if (result === "done" && next) {
        if (quiet) dropHeartMessage();
        else saved(message);
      }
      return result;
    };

    return {
      saved,
      removed,
      /**
       * quiet: the page answers a save itself. onRestored: after «ביטול».
       * @param {string | number} producerId @param {boolean} next @param {SetHeart} setHeart
       * @param {{ quiet?: boolean, onRestored?: () => void }} [options]
       */
      business: (producerId, next, setHeart, options = {}) =>
        run((onRemoved) => setFavorite(producerId, next, setHeart, onRemoved), t("saved_business_toast"), next, options),
      /** @param {string} type @param {string | number} id @param {boolean} next @param {SetHeart} setHeart */
      item: (type, id, next, setHeart) =>
        run((onRemoved) => setSavedItem(type, id, next, setHeart, onRemoved), t("saved_toast"), next, {}),
    };
  }, [t, tCommon, tError]);
}
