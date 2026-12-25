// @ts-check
"use client";

import { useEffect, useState } from "react";
import { HeartStraight } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/lib/auth-context";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import { setFavoritedLocal } from "@/lib/favorites-cache";
import { watchFavorited } from "@/lib/watch-favorited";
import { forgetGuestFavorites } from "@/lib/guest-favorites";
import { useGuestHeart } from "@/lib/use-guest-heart";
import LoginPromptModal from "./LoginPromptModal";
import AlertPrefsPanel from "./AlertPrefsPanel";
import { labelInName } from "@/lib/label-in-name";
import { playSaveBloom } from "@/lib/save-bloom";
import {
  BUSINESS_ACTION_BUTTON,
  OVERLAY_ICON_BUTTON,
  OVERLAY_ICON_FACE,
  OVERLAY_ICON_SIZE,
  ACTION_TILE,
  ACTION_TILE_FACE,
  ACTION_TILE_LABEL,
  overlayIconInk,
} from "@/components/ui/overlay-icon-button";
import Pressable from "@/components/ui/Pressable";
import BusinessHeartGlyph from "@/components/ui/BusinessHeartGlyph";

/**
 * FavoriteButton — save button for a producer. Visible to guests too
 * (per MEH-8 guest-browsing spec): a guest's save stays in the browser
 * (MEH-4785, lib/use-guest-heart.js) and moves to the account on sign-in.
 * The login prompt opens only when the browser could not keep it.
 *
 * Variants:
 *   - "default" (sidebar pair with ShareButton)    — emoji heart in a 44×44 tap target
 *   - "gallery" (absolute overlay on ImageGallery) — 32px white circle in a 44px hit area (MEH-3115), HeartStraight icon
 *   - "action" (a row of round actions on a plain surface, the map's picked card) — 44px soft-green circle, no shadow
 *   - "inline"  (next to <h1> in producer header)  — small heart + "שמור" text
 *
 * Shared behavior: reads favorited state from the shared favorites-cache
 * (hydrated once per session, no per-mount fetch), optimistic POST/DELETE
 * toggle (logged-in only) that writes setFavoritedLocal so card hearts stay
 * in sync, toast, disabled:opacity-60 while loading, aria-pressed +
 * aria-label for accessibility.
 *
 * MEH-54: after favoriting, shows AlertPrefsPanel inline (default + inline variants).
 * MEH-643/MEH-636: saved ink is primary green, NEVER red (matches CardHeart).
 * MEH-1325: migrated off the per-mount GET + local state onto favorites-cache
 * (ensureFavoritesLoaded / subscribeFavorites / setFavoritedLocal) — a save on
 * /producer now reflects in every subscribed CardHeart in the same session
 * (and vice-versa), and the saved ink turned green.
 *
 * MEH-1693: `onFavorited` lets a PAGE own the post-save panel instead of this
 * component. The inline mount below is suppressed for the two variants whose
 * layout it breaks — "quiet" (a block panel inside an lg:absolute-pinned row)
 * and "gallery" (inside an absolute hero overlay) — which is exactly why the
 * producer page had no post-save panel at all before this ticket. Surfaces
 * that pass `onFavorited` render the panel themselves at a sane position;
 * surfaces that don't keep the historical inline behaviour untouched.
 */
/** @param {Parameters<typeof ProducerFavoriteButton>[0]} props */
export default function FavoriteButton(props) {
  // A map pin can change while the previous pin's save is still on its way.
  return <ProducerFavoriteButton key={props.producerId} {...props} />;
}

/** @param {{ producerId: number | string, producerName?: string, variant?: "default" | "gallery" | "action" | "inline" | "quiet", onFavorited?: () => void, businessAction?: boolean }} props */
function ProducerFavoriteButton({
  producerId,
  producerName = "",
  variant = "default",
  onFavorited,
  businessAction = false,
}) {
  const t = useTranslations("favorites.button");
  // MEH-848: shared generic error copy (collapsed from favorites.button.error_generic).
  const tError = useTranslations("error");
  const { user } = useAuth();
  const [accountFavorited, setFavorited] = useState(false);
  const guest = useGuestHeart(producerId);
  const favorited = user ? accountFavorited : guest.saved;
  const [loading, setLoading] = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [showAlertPanel, setShowAlertPanel] = useState(false);

  useEffect(() => {
    if (!user) return;
    // MEH-1325: read from the shared favorites-cache instead of a per-mount
    // GET /users/me/favorites — mirrors CardHeart (ProducerCard.jsx). The cache
    // hydrates once; subscribing keeps this button in sync with card hearts.
    return watchFavorited(producerId, setFavorited);
  }, [user, producerId]);

  const toggle = async (e) => {
    // `onFavorited` stays quiet for a guest: it opens the updates dialog,
    // which needs an account.
    if (!user) {
      if (!guest.toggle(e?.currentTarget)) setShowLoginModal(true);
      return;
    }
    const next = !favorited;
    // Seeds open from the heart on a save only; an unsave stays quiet.
    if (next) playSaveBloom(e?.currentTarget);
    setLoading(true);
    // MEH-1325: optimistic — flip local state AND the shared cache before the
    // network round-trip so subscribed card hearts update immediately; revert
    // both on failure. Mirrors CardHeart (ProducerCard.jsx).
    setFavorited(next);
    setFavoritedLocal(producerId, next);
    // A save still waiting in the browser must not bring it back later.
    if (!next) forgetGuestFavorites([producerId]);
    try {
      if (next) {
        await api.post(`/users/me/favorites/${producerId}`);
        // MEH-1334: quiet (header actions row) suppresses the inline panel
        // like gallery — a block panel inside the flex row breaks the layout,
        // and this page never showed it before (its only mount was gallery).
        if (variant !== "gallery" && variant !== "quiet" && variant !== "action") setShowAlertPanel(true);
        // MEH-1693: page-level handoff. Fires for EVERY variant — the two
        // suppressed above are precisely the ones that need it, and a surface
        // that passes no callback is unaffected. Placed after the await so it
        // only fires on a save the server accepted.
        onFavorited?.();
        // MEH-2535: a page that handles the save itself (onFavorited opens the
        // business page's «קבלת עדכונים» dialog) gets no toast on top of it —
        // two confirmations for one tap, and on a phone the toast covers the
        // dialog. The first-time hint is not burned here: its flag is only
        // written when the hint is actually shown.
        if (onFavorited) {
          // The page's own feedback stands in for the toast.
        // eslint-disable-next-line no-restricted-syntax -- read inside a click or submit handler, after the page is on screen
        } else if (!localStorage.getItem("favorite_hint_shown")) {
          localStorage.setItem("favorite_hint_shown", "1");
          showToast.success(t("saved_toast_first_time"), {
            icon: <HeartStraight size={18} weight="fill" />,
            duration: 4000,
          });
        } else {
          showToast.success(t("saved_toast"), {
            icon: <HeartStraight size={18} weight="fill" />,
          });
        }
      } else {
        await api.delete(`/users/me/favorites/${producerId}`);
        setShowAlertPanel(false);
        showToast.success(t("removed_toast"));
      }
    } catch (err) {
      // MEH-730 idempotent DELETE-404: the favorite was already gone
      // server-side — keep the heart un-filled (don't revert), matching
      // CardHeart's handling.
      if (!next && err?.response?.status === 404) {
        setShowAlertPanel(false);
        setLoading(false);
        return;
      }
      setFavorited(!next);
      setFavoritedLocal(producerId, !next);
      showToast.error(tError("generic"));
    }
    setLoading(false);
  };

  const label = favorited ? t("remove_aria") : t("add_aria");
  const commonProps = {
    onClick: toggle,
    disabled: loading,
    title: label,
    "aria-label": label,
    "aria-pressed": favorited,
  };

  // Capture current path for the login `next=` param — evaluated at
  // click time via the modal's own nextPath prop, so client-side
  // navigation between producer pages stays accurate.
  const nextPath =
    typeof window !== "undefined"
      ? window.location.pathname + window.location.search
      : "/";

  let button;
  if (businessAction) {
    const accessibleName = variant === "quiet" ? labelInName(t("quiet_label"), label) : label;
    button = (
      <Pressable type="submit" {...commonProps} aria-label={accessibleName}
        title={accessibleName} className={BUSINESS_ACTION_BUTTON}>
        <BusinessHeartGlyph filled={favorited} />
      </Pressable>
    );
  } else if (variant === "gallery") {
    button = (
      <Pressable type="submit"
        {...commonProps}
        // MEH-3115: 44px hit area, 32px face — shared with share + bell.
        className={OVERLAY_ICON_BUTTON}
      >
        <span className={OVERLAY_ICON_FACE}>
          <HeartStraight
            size={OVERLAY_ICON_SIZE}
            weight={favorited ? "fill" : "regular"}
            className={overlayIconInk(favorited)}
            aria-hidden="true"
          />
        </span>
      </Pressable>
    );
  } else if (variant === "action") {
    // Map picked card (Sapir 20/12 + 21/12): the heart in the one action row,
    // the same green circle as Waze / Google Maps / WhatsApp beside it, with
    // «שמירה» under it as the quiet variant has. Saved = filled heart +
    // aria-pressed. WCAG 2.5.3: the name starts with the visible word.
    button = (
      <Pressable
        type="submit"
        {...commonProps}
        aria-label={labelInName(t("quiet_label"), label)}
        className={ACTION_TILE}
      >
        <span className={ACTION_TILE_FACE}>
          <HeartStraight
            size={OVERLAY_ICON_SIZE}
            weight={favorited ? "fill" : "regular"}
            aria-hidden="true"
          />
        </span>
        <span className={ACTION_TILE_LABEL}>{t("quiet_label")}</span>
      </Pressable>
    );
  } else if (variant === "quiet") {
    // MEH-1334: header quiet-actions row — borderless icon + locked label
    // "שמירה"; ≥44px hit-area via min-h + transparent padding (visual size
    // unchanged, revision-2 #5). Saved state = filled primary heart.
    // WCAG 2.5.3: the name starts with the visible «שמירה» (axe 4.14).
    button = (
      <Pressable type="submit"
        {...commonProps}
        aria-label={labelInName(t("quiet_label"), label)}
        className={`inline-flex items-center gap-1.5 min-h-touch py-2 text-sm font-medium rounded transition disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-primary ${
          favorited ? "text-primary" : "text-text hover:text-primary"
        }`}
      >
        <HeartStraight
          size={18}
          weight={favorited ? "fill" : "regular"}
          className={favorited ? "text-primary" : "text-primary-dark"}
          aria-hidden="true"
        />
        {t("quiet_label")}
      </Pressable>
    );
  } else if (variant === "inline") {
    button = (
      <Pressable type="submit"
        {...commonProps}
        aria-label={labelInName(t("inline_label"), label)}
        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium min-h-[32px] border transition disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-primary ${
          favorited
            ? "bg-primary/10 text-primary-dark border-primary/30 hover:bg-primary/15"
            : "bg-surface text-text border-border hover:bg-green-50"
        }`}
      >
        <HeartStraight
          size={14}
          weight={favorited ? "fill" : "regular"}
          aria-hidden="true"
        />
        {t("inline_label")}
      </Pressable>
    );
  } else {
    // default — MEH-990: Phosphor heart (was a ❤️/🤍 emoji pair, Emoji LOCK).
    button = (
      <Pressable type="submit"
        {...commonProps}
        className="min-w-touch min-h-touch flex items-center justify-center hover:scale-110 transition disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-primary rounded-lg p-1"
      >
        <HeartStraight
          size={24}
          weight={favorited ? "fill" : "regular"}
          className={favorited ? "text-primary" : "text-fg-muted"}
          aria-hidden="true"
        />
      </Pressable>
    );
  }

  return (
    <>
      {button}
      {showAlertPanel && favorited && user && (
        <div className="mt-3">
          <AlertPrefsPanel
            producerId={producerId}
            producerName={producerName}
            onClose={() => setShowAlertPanel(false)}
          />
        </div>
      )}
      <LoginPromptModal
        open={showLoginModal}
        reason="favorite"
        onSignedIn={() => setShowLoginModal(false)}
        onClose={() => {
          guest.dismiss();
          setShowLoginModal(false);
        }}
        message={t("login_prompt_message")}
        nextPath={nextPath}
      />
    </>
  );
}
