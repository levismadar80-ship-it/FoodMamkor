"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { HeartStraight } from "@phosphor-icons/react";
import Pressable from "@/components/ui/Pressable";
import { playSaveBloom } from "@/lib/save-bloom";
import { useAuth } from "@/lib/auth-context";
import { showToast } from "@/lib/toast";
import { enqueueFavoriteOnLogin } from "@/lib/post-login-action";
import { setFavoritedLocal } from "@/lib/favorites-cache";
import { watchFavorited } from "@/lib/watch-favorited";
import api from "@/lib/api";

/**
 * Card-level heart. Distinct from <FavoriteButton> (producer detail):
 *   - No fetch on mount (reads from favorites-cache hydrated once).
 *   - Logged-out guests get optimistic local fill + snackbar-with-link.
 *   - Hidden when the viewer owns this producer.
 * MEH-643: green ink (NEVER red, MEH-636) — outline default, green fill saved.
 */
export default function CardHeart({ producer, onCountChange = undefined, onPhoto = false }) {
  const t = useTranslations();
  const { user } = useAuth();
  const [favorited, setFavorited] = useState(false);
  const [guestSaved, setGuestSaved] = useState(false);

  // MEH-730 (restored from pre-v4): clear the guest-saved flag the moment a
  // user logs in — otherwise a heart saved as guest stays visually stuck
  // "on" even when the account's real favorites say otherwise, and after a
  // logout in place a guest tap works again. MEH-4467: cleared during render
  // (guarded), not in the effect below.
  if (user && guestSaved) setGuestSaved(false);

  useEffect(() => {
    if (!user) return;
    return watchFavorited(producer.id, setFavorited);
  }, [user, producer.id]);

  if (user && user.producer_id === producer.id) return null;

  const filled = favorited || guestSaved;

  const toggle = async (e) => {
    e.stopPropagation();
    e.preventDefault();

    if (!user) {
      if (guestSaved) return; // one-shot for guests per session
      setGuestSaved(true);
      playSaveBloom(e.currentTarget);
      enqueueFavoriteOnLogin(producer.id);
      const nextPath =
        typeof window !== "undefined"
          ? window.location.pathname + window.location.search
          : "/";
      showToast.info(t("producer.card.favorites.saved_login_prompt"), {
        duration: 5000,
        action: {
          label: t("producer.card.favorites.login_cta"),
          href: `/login?redirect=${encodeURIComponent(nextPath)}`,
        },
      });
      return;
    }

    const next = !favorited;
    // Seeds open from the heart on a save only; an unsave stays quiet.
    if (next) playSaveBloom(e.currentTarget);
    setFavorited(next);
    setFavoritedLocal(producer.id, next);
    onCountChange?.(next ? 1 : -1);
    try {
      if (next) {
        await api.post(`/users/me/favorites/${producer.id}`);
        // MEH-2526: after the server accepts, point at where updates live.
        showToast.success(t("producer.card.favorites.saved_toast"), {
          icon: <HeartStraight size={18} weight="fill" />,
          duration: 5000,
        });
      } else {
        await api.delete(`/users/me/favorites/${producer.id}`);
      }
    } catch (err) {
      // MEH-730 (restored from pre-v4): 404 on DELETE means the favorite was
      // already gone server-side — keep the heart un-filled and only revert
      // the optimistic count decrement; a full state revert would re-fill
      // the heart for a favorite that doesn't exist.
      if (!next && err?.response?.status === 404) {
        onCountChange?.(1);
        return;
      }
      setFavorited(!next);
      setFavoritedLocal(producer.id, !next);
      onCountChange?.(next ? -1 : 1);
      showToast.error(t("error.generic"));
    }
  };

  // The heart is the only visible shape, with a full 44px button behind it.
  // A dark silhouette keeps the white glyph visible on bright photos.
  return (
    <Pressable
      type="button"
      onClick={toggle}
      aria-label={t("producer.card.favorites.aria")}
      aria-pressed={filled}
      title={t("producer.card.favorites.aria")}
      data-testid="card-heart"
      data-photo={onPhoto || undefined}
      className="absolute top-2 end-2 sm:top-3 sm:end-3 z-10 grid size-11 place-items-center rounded-lg bg-transparent focus-ring"
    >
      {onPhoto && <HeartStraight size={24} weight={filled ? "fill" : "bold"}
        className={`col-start-1 row-start-1 drop-shadow-[0_1px_2px_black] ${filled ? "text-white" : "text-black/85"}`} aria-hidden="true" />}
      <HeartStraight size={onPhoto && filled ? 21 : 24}
        weight={filled ? "fill" : "regular"}
        className={`col-start-1 row-start-1 ${onPhoto && !filled ? "text-white" : "text-primary"}`}
        aria-hidden="true"
      />
    </Pressable>
  );
}
