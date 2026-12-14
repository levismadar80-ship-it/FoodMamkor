"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { HeartStraight } from "@phosphor-icons/react";
import Pressable from "@/components/ui/Pressable";
import LoginPromptModal from "@/components/LoginPromptModal";
import { playSaveBloom } from "@/lib/save-bloom";
import { useAuth } from "@/lib/auth-context";
import { showToast } from "@/lib/toast";
import { cancelFavoriteOnLogin, enqueueFavoriteOnLogin } from "@/lib/post-login-action";
import { setFavoritedLocal } from "@/lib/favorites-cache";
import { watchFavorited } from "@/lib/watch-favorited";
import api from "@/lib/api";

const HEART_PATH = "M12 20.2 4.5 12.8a4.6 4.6 0 0 1 6.5-6.5l1 1 1-1a4.6 4.6 0 0 1 6.5 6.5L12 20.2Z";

/**
 * Card-level heart. Distinct from <FavoriteButton> (producer detail):
 *   - No fetch on mount (reads from favorites-cache hydrated once).
 *   - Logged-out guests see the shared sign-in prompt, never a falsely filled heart.
 *   - Hidden when the viewer owns this producer.
 * MEH-643: green ink (NEVER red, MEH-636) — outline default, green fill saved.
 */
export default function CardHeart({ producer, onCountChange = undefined, onPhoto = false }) {
  const t = useTranslations();
  const { user } = useAuth();
  const [favorited, setFavorited] = useState(false);
  const [showLogin, setShowLogin] = useState(false);
  const [pending, setPending] = useState(false);
  const mutation = useRef(false);

  useEffect(() => {
    if (!user) return;
    return watchFavorited(producer.id, setFavorited);
  }, [user, producer.id]);

  if (user && user.producer_id === producer.id) return null;

  const filled = Boolean(user && favorited);

  const toggle = async (e) => {
    e.stopPropagation();
    e.preventDefault();

    if (!user) {
      enqueueFavoriteOnLogin(producer.id);
      setShowLogin(true);
      return;
    }

    if (mutation.current) return;
    mutation.current = true;
    setPending(true);
    const next = !filled;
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
    } finally {
      mutation.current = false;
      setPending(false);
    }
  };

  // The heart is the only visible shape, with a full 44px button behind it.
  // A dark silhouette keeps the white glyph visible on bright photos.
  return (
    <>
    <Pressable
      type="button"
      onClick={toggle}
      aria-label={t("producer.card.favorites.aria")}
      aria-pressed={user ? filled : undefined}
      aria-haspopup={user ? undefined : "dialog"}
      aria-busy={pending || undefined}
      aria-disabled={pending || undefined}
      title={t("producer.card.favorites.aria")}
      data-testid="card-heart"
      data-photo={onPhoto || undefined}
      className="absolute top-2 end-2 sm:top-3 sm:end-3 z-10 grid size-11 place-items-center rounded-lg bg-transparent focus-ring"
    >
      <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24"
        className="block shrink-0" data-testid="card-heart-glyph">
        {/* Same geometry for both strokes. No stacking or SVG weight differences
            between the ink and its outline, even on a nearly black photo. */}
        {onPhoto && <path d={HEART_PATH} fill="none" stroke="#15201b" strokeWidth="4.4"
          strokeLinejoin="round" strokeLinecap="round" />}
        <path d={HEART_PATH}
          fill={filled ? "rgb(var(--color-primary))" : "none"}
          stroke={onPhoto ? "#fff" : "rgb(var(--color-primary))"}
          strokeWidth={onPhoto && filled ? "1.5" : "2.15"}
          strokeLinejoin="round" strokeLinecap="round" data-ink="" />
      </svg>
    </Pressable>
    {showLogin && <LoginPromptModal open reason="favorite"
      nextPath={window.location.pathname + window.location.search}
      onSignedIn={() => setShowLogin(false)}
      onClose={() => {
        cancelFavoriteOnLogin(producer.id);
        setShowLogin(false);
      }} />}
    </>
  );
}
