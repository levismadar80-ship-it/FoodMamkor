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
export default function CardHeart({ producer, onCountChange = undefined }) {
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

  // MEH-643/MEH-472: single gerund aria "שמירה" (matches the "טעינה" pattern).
  // MEH-991 (CARD-05): cream circle per Populated frame.
  // MEH-1028 (CARD-27): mobile density variant — 34px box + 8px inset on <640px;
  // desktop keeps the 44px touch-target box + 12px inset (sm: up). The mobile 34px
  // circle stays (v4 design lock); MEH-3195 gives it a 44px hit area (below).
  return (
    <Pressable
      type="button"
      onClick={toggle}
      aria-label={t("producer.card.favorites.aria")}
      aria-pressed={filled}
      title={t("producer.card.favorites.aria")}
      data-testid="card-heart"
      className="absolute top-2 end-2 sm:top-3 sm:end-3 z-10 w-[34px] h-[34px] sm:w-11 sm:h-11 bg-background/90 hover:bg-background border border-border shadow-sm rounded-full flex items-center justify-center transition-colors duration-base ease-quart focus-ring before:absolute before:-inset-[6px] before:content-['']"
      // MEH-3195: the 34px circle (1px border, 32px padding box) gets a 44px
      // tap area: the ::before is placed from the padding box, so 32 + 2×6.
    >
      {/* Green ink, never red (MEH-636): outline default, green fill when saved. */}
      <HeartStraight
        size={24}
        weight={filled ? "fill" : "regular"}
        className="text-primary"
        aria-hidden="true"
      />
    </Pressable>
  );
}
