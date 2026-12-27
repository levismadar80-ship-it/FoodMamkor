// @ts-check
"use client";

/**
 * Purpose: The favourite heart on a business card (the business page has its own FavoriteButton).
 */
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { HeartStraight } from "@phosphor-icons/react";
import Pressable from "@/components/ui/Pressable";
import BusinessHeartGlyph from "@/components/ui/BusinessHeartGlyph";
import {
  BUSINESS_ACTION_BUTTON, OVERLAY_ICON_BUTTON, OVERLAY_ICON_FACE, OVERLAY_ICON_SIZE, overlayIconInk,
} from "@/components/ui/overlay-icon-button";
import { playSaveBloom } from "@/lib/save-bloom";
import { useGuestHeart } from "@/lib/use-guest-heart";
import { labelWithItem } from "@/lib/label-in-name";
import { useAuth } from "@/lib/auth-context";
import { showToast } from "@/lib/toast";
import { setFavorite } from "@/lib/favorite-save";
import { watchFavorited } from "@/lib/watch-favorited";
import { optionalChunk } from "@/lib/optional-chunk";

// Opens only when the browser could not keep a guest's save, so its code (and
// the Google sign-in it brings) stays out of every list's first load (spec 60).
const LoginPromptModal = dynamic(optionalChunk(() => import("@/components/LoginPromptModal"), "LoginPromptModal"), { ssr: false });

/**
 * Card-level heart. Distinct from <FavoriteButton> (producer detail):
 *   - No fetch on mount (reads from favorites-cache hydrated once).
 *   - A guest's save stays in the browser (MEH-4785, lib/use-guest-heart.js);
 *     the sign-in prompt opens only when the browser could not keep it.
 *   - Hidden when the viewer owns this producer.
 * MEH-643: green ink (NEVER red, MEH-636) — outline default, green fill saved.
 * `variant="row"` (27/12/2026): on the small photo of a list row, the round
 * face the hearts of the events list have (SaveButton); the caller places it.
 *
 * @param {{ producer: any, onCountChange?: (delta: number) => void, variant?: "card" | "row" }} props
 */
export default function CardHeart({ producer, onCountChange = undefined, variant = "card" }) {
  const t = useTranslations();
  const { user } = useAuth();
  const [favorited, setFavorited] = useState(false);
  const [showLogin, setShowLogin] = useState(false);
  const [pending, setPending] = useState(false);
  const mutation = useRef(false);
  const guest = useGuestHeart(producer.id);

  useEffect(() => {
    if (!user) return;
    return watchFavorited(producer.id, setFavorited);
  }, [user, producer.id]);

  if (user && user.producer_id === producer.id) return null;

  const filled = user ? favorited : guest.saved;

  const toggle = async (e) => {
    e.stopPropagation();
    e.preventDefault();

    if (!user) {
      if (!guest.toggle(e.currentTarget)) setShowLogin(true);
      return;
    }

    if (mutation.current) return;
    mutation.current = true;
    setPending(true);
    const next = !filled;
    // Seeds open from the heart on a save only; an unsave stays quiet.
    if (next) playSaveBloom(e.currentTarget);
    onCountChange?.(next ? 1 : -1);
    const result = await setFavorite(producer.id, next, setFavorited);
    mutation.current = false;
    setPending(false);
    // «gone» too: the server had no such save, so the count was never up.
    if (result !== "done") onCountChange?.(next ? -1 : 1);
    if (result === "failed") showToast.error(t("error.generic"));
    // MEH-2526: after the server accepts, point at where updates live.
    if (next && result === "done") {
      showToast.success(t("producer.card.favorites.saved_toast"), {
        icon: <HeartStraight size={18} weight="fill" />,
        duration: 5000,
      });
    }
  };

  const label = labelWithItem(t("producer.card.favorites.aria"), producer.name);
  const inRow = variant === "row";
  // The same green glyph and 44px button as the business page.
  return (
    <>
    <Pressable
      type="button"
      onClick={toggle}
      aria-label={label}
      aria-pressed={filled}
      aria-busy={pending || undefined}
      aria-disabled={pending || undefined}
      title={label}
      data-testid="card-heart"
      data-card-heart=""
      className={inRow ? OVERLAY_ICON_BUTTON : `absolute top-2 end-2 sm:top-3 sm:end-3 z-10 ${BUSINESS_ACTION_BUTTON}`}
    >
      {inRow ? (
        <span className={OVERLAY_ICON_FACE}>
          <HeartStraight size={OVERLAY_ICON_SIZE} weight={filled ? "fill" : "regular"} className={overlayIconInk(filled)} aria-hidden="true" />
        </span>
      ) : (
        <BusinessHeartGlyph filled={filled} testId="card-heart-glyph" />
      )}
    </Pressable>
    {showLogin && <LoginPromptModal open reason="favorite"
      nextPath={window.location.pathname + window.location.search}
      onSignedIn={() => setShowLogin(false)}
      onClose={() => {
        guest.dismiss();
        setShowLogin(false);
      }} />}
    </>
  );
}
