// @ts-check
"use client";

import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { rescueBagsEnabled } from "@/lib/rescue";
import { Bell } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/lib/auth-context";
import api from "@/lib/api";
import { postFavorite, putFavoriteAlerts } from "@/lib/favorite-save";
import { dropHeartMessage } from "@/lib/use-heart-save";
import { showToast } from "@/lib/toast";
import {
  isFavorited as isFavoritedCache,
  setFavoritedLocal,
} from "@/lib/favorites-cache";
import { watchFavorited } from "@/lib/watch-favorited";
import {
  clearPendingAction,
  consumePendingAction,
  setPendingAction,
} from "@/lib/pending-action";
import { QUIET_ROW_CTA, QUIET_ROW_SHAPE } from "@/components/quiet-row-button";
import LoginPromptModal from "./LoginPromptModal";
import {
  BUSINESS_ACTION_BUTTON, BUSINESS_ACTION_ICON, BUSINESS_ACTION_SIZE,
  OVERLAY_ICON_BUTTON,
  OVERLAY_ICON_FACE,
  OVERLAY_ICON_SIZE,
  overlayIconInk,
} from "@/components/ui/overlay-icon-button";
import Pressable from "@/components/ui/Pressable";

/**
 * MEH-2526 — the producer page's permanent "get updates" toggle.
 *
 * Before this, the only way to turn per-business updates on was the panel that
 * opens right after a save, or the bell on /favorites — the owner herself could
 * not find it. This button is always rendered, on every viewport.
 *
 *   guest            → the same login hand-off FavoriteButton uses; the intent
 *                      is stored as "updates" and completed after sign-in
 *   not saved        → POST favorite, then PUT alerts ON (the backend rejects an
 *                      alerts PUT for a business that is not saved)
 *   saved, off       → PUT alerts ON
 *   saved, on        → PUT alerts OFF — every alert type false. The favorite
 *                      stays; the chosen channel (WhatsApp) is kept, so turning
 *                      updates back on does not ask for it again.
 *
 * "On" = an alert row exists AND at least one alert type is on — the same
 * predicate fire_alerts uses, so the button never claims updates that will not
 * be sent for type reasons. A stored row with no delivery channel reads OFF
 * (MEH-4467: that is how a stop from WhatsApp leaves it). When the button turns
 * updates on with no channel it reads ON and opens the page's AlertPrefsPanel
 * (onOpenAlerts), which says a channel is required.
 *
 * Reuses the two existing endpoints only: POST /users/me/favorites/{id} and
 * GET/PUT /users/me/favorites/{id}/alerts. `refreshSignal` re-reads the prefs
 * when it changes (ProducerHeader passes the panel's open state, so a save in
 * the panel is reflected here once it closes). The reverse direction is
 * `onChanged`, called after every successful write, so the page can re-mount an
 * open panel instead of leaving it on pre-write values. A failed prefs GET
 * leaves the button disabled rather than assuming OFF.
 */
// MEH-4569: notify_new_post (an update the business wrote) is a base type.
const BASE_TYPES = ["notify_new_event", "notify_new_product", "notify_delivery_area", "notify_new_recipe", "notify_new_group_buy", "notify_new_post"];
// MEH-3117: the rescue type counts only where the pilot is on. With it off the
// panel shows no rescue row, so counting it would let the button read ON with
// every visible switch off (reviewer, 14/11). Off → the field is not sent and
// the API default keeps it.
const TYPES = rescueBagsEnabled() ? [...BASE_TYPES, "notify_new_rescue"] : BASE_TYPES;

// MEH-2562: the pill sat alone under the header and read as an orphan. On the
// page it now matches its neighbours instead: "gallery" = the hero circle
// beside share + heart (mobile), "quiet" = the desktop actions row next to
// «שמירה» / «שיתוף». Same anatomy as FavoriteButton's variants of those names.
const FOCUS = "transition disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-primary";
const VARIANT_CLASS = {
  pill: (on) =>
    `inline-flex items-center gap-1.5 min-h-touch px-4 rounded-full text-sm font-medium border ${FOCUS} ${
      on
        ? "bg-primary/10 text-primary-dark border-primary/30 hover:bg-primary/15"
        : "bg-surface text-text border-border hover:bg-green-50"
    }`,
  // MEH-4467: under the contact button on the order page, the same look.
  row: (on) =>
    `disabled:opacity-50 ${on ? `${QUIET_ROW_SHAPE} bg-primary/10 text-primary border-primary/30 hover:bg-primary/15` : QUIET_ROW_CTA}`,
  // MEH-3115: the shared photo-button anatomy; the face is drawn inside.
  gallery: () => OVERLAY_ICON_BUTTON,
  quiet: (on) =>
    `inline-flex items-center gap-1.5 min-h-touch py-2 text-sm font-medium rounded ${FOCUS} ${
      on ? "text-primary" : "text-text hover:text-primary"
    }`,
};

// Beside the label; every other variant is 18.
const BELL_SIZE = { quiet: 17, row: 20 };

const typesTo = (value) => Object.fromEntries(TYPES.map((k) => [k, value]));

const updatesWanted = (/** @type {any} */ prefs) =>
  Boolean(prefs?.enabled && TYPES.some((k) => prefs[k]));

/**
 * @param {{
 *   producerId: string,
 *   onOpenAlerts?: () => void,
 *   onChanged?: () => void,
 *   refreshSignal?: unknown,
 *   variant?: "pill" | "gallery" | "quiet" | "row",
 *   businessAction?: boolean,
 *   returnPath?: string,
 * }} props
 */
export default function ProducerUpdatesButton({
  producerId,
  onOpenAlerts,
  onChanged,
  refreshSignal,
  variant = "pill",
  businessAction = false,
  returnPath,
}) {
  const t = useTranslations("favorites");
  const tError = useTranslations("error");
  const tPrefs = useTranslations("sweep_tail.alert_prefs");
  const { user } = useAuth();
  // null = not known yet (favorites cache / prefs still loading)
  const [favorited, setFavorited] = useState(null);
  const [prefs, setPrefs] = useState(null);
  // A failed prefs GET is NOT "no prefs": treating it as OFF would let the next
  // click PUT defaults over a stored row (e.g. drop a WhatsApp opt-in). The
  // button stays inert until a later read (refreshSignal) succeeds.
  const [loadFailed, setLoadFailed] = useState(false);
  // Bumped after every write; a GET that started before the bump is stale and
  // must not overwrite the state the write just set.
  const writeVersion = useRef(0);
  const [busy, setBusy] = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false);

  const hasPhone = !!(user?.phone && user.phone.trim());

  useEffect(() => {
    if (!user) {
      setFavorited(null);
      setPrefs(null);
      return undefined;
    }
    return watchFavorited(producerId, setFavorited);
  }, [user, producerId]);

  // Prefs are only meaningful for a saved business (the PUT requires it).
  useEffect(() => {
    if (!user || favorited === null) {
      setPrefs(null);
      setLoadFailed(false);
      return undefined;
    }
    if (!favorited) {
      setPrefs({ enabled: false });
      setLoadFailed(false);
      return undefined;
    }
    let alive = true;
    const version = writeVersion.current;
    const current = () => alive && version === writeVersion.current;
    api
      .get(`/users/me/favorites/${producerId}/alerts`)
      .then((r) => {
        if (!current()) return;
        setPrefs(r.data || { enabled: false });
        setLoadFailed(false);
      })
      .catch(() => {
        if (current()) setLoadFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [user, favorited, producerId, refreshSignal]);

  // Turned on by a press on this page view: ON while the channel is being chosen.
  const [justOn, setJustOn] = useState(false);
  const hasChannel = Boolean(prefs?.whatsapp_opt_in || prefs?.has_push || justOn);
  const on = Boolean(user && favorited && updatesWanted(prefs) && hasChannel);

  const toggle = useCallback(async () => {
    if (!user) {
      setPendingAction("updates", producerId);
      setShowLoginModal(true);
      return;
    }
    setBusy(true);
    const before = prefs;
    try {
      let saved = isFavoritedCache(producerId);
      if (!saved) {
        await postFavorite(producerId);
        setFavoritedLocal(producerId, true);
        dropHeartMessage();
        saved = true;
      }
      const currentlyOn = saved && updatesWanted(prefs) && hasChannel;
      const next = !currentlyOn;
      const whatsapp = Boolean(prefs?.whatsapp_opt_in && hasPhone);
      const body = {
        // Types still on with no channel: a stop from WhatsApp left what she
        // chose, so turning on brings back that and not every type.
        ...(next && updatesWanted(prefs)
          ? Object.fromEntries(TYPES.map((k) => [k, Boolean(prefs[k])]))
          : typesTo(next)),
        whatsapp_opt_in: whatsapp,
        // null keeps any stored push subscription (alerts.py only overwrites
        // when a value is sent).
        push_subscription: null,
      };
      await putFavoriteAlerts(producerId, body);
      writeVersion.current += 1;
      setPrefs({ ...(prefs || {}), ...body, enabled: true });
      setJustOn(next);
      // The save above re-triggers the prefs read (favorites subscription)
      // while the PUT is in flight; if that read failed, the write we just
      // made is the known state now — the button must not stay inert.
      setLoadFailed(false);
      // Lets the page re-read an AlertPrefsPanel that is open right now —
      // otherwise its Save would PUT the pre-write values back.
      onChanged?.();
      if (next && !whatsapp && !prefs?.has_push) {
        // No delivery channel yet — open the panel where it is chosen.
        onOpenAlerts?.();
      } else {
        showToast.success(tPrefs("save_success_toast"));
      }
    } catch {
      writeVersion.current += 1;
      setPrefs(before);
      showToast.error(tError("generic"));
    } finally {
      setBusy(false);
    }
  }, [user, producerId, prefs, hasChannel, hasPhone, onOpenAlerts, onChanged, tPrefs, tError]);

  // Finish a guest's "updates" intent after sign-in (one-shot, see
  // lib/pending-action). Waits until the prefs are known so the toggle reads
  // the real state; if updates are already on there is nothing to do.
  // MEH-4167: an Effect Event, not a ref written during render.
  const toggleForIntent = useEffectEvent(() => toggle());
  const intentRef = useRef(null);
  useEffect(() => {
    if (!user) return;
    const intent = consumePendingAction("updates", producerId);
    if (!intent) return;
    intentRef.current = intent;
    window.scrollTo({ top: intent.scrollY });
  }, [user, producerId]);
  useEffect(() => {
    if (!intentRef.current || prefs === null || loadFailed || busy) return;
    intentRef.current = null;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- runs the guest's saved post-login action once; was hidden behind a ref before MEH-4167
    if (!on) toggleForIntent();
  }, [prefs, on, busy, loadFailed]);

  // MEH-2526: a page that cannot be reopened after sign-in (the guest order
  // page lives on a #t= token) names where to come back instead.
  const nextPath =
    returnPath ?? (typeof window !== "undefined" ? window.location.pathname + window.location.search : "/");

  return (
    <>
      <Pressable
        type="button"
        onClick={toggle}
        busy={busy}
        disabled={Boolean(user) && (prefs === null || loadFailed)}
        aria-pressed={on}
        // The circle carries no visible text, so the label moves to aria-label.
        aria-label={businessAction || variant === "gallery" ? t("updates_button.label") : undefined}
        data-testid="producer-updates-button"
        data-variant={variant}
        title={businessAction ? t("updates_button.label") : undefined}
        className={businessAction ? BUSINESS_ACTION_BUTTON : VARIANT_CLASS[variant](on)}
      >
        {businessAction ? (
          <Bell size={BUSINESS_ACTION_SIZE} weight={on ? "fill" : "regular"}
            className={BUSINESS_ACTION_ICON} aria-hidden="true" />
        ) : variant === "gallery" ? (
          // MEH-3115: same ink as the heart beside it — text colour while off,
          // green only once on (it read green while off before).
          <span className={OVERLAY_ICON_FACE}>
            <Bell size={OVERLAY_ICON_SIZE} weight={on ? "fill" : "regular"} className={overlayIconInk(on)} aria-hidden="true" />
          </span>
        ) : (
          <>
            {/* icon-ok: 17 is the quiet row's size from before MEH-3115 — the old nested ternary hid it from IconScaleGuard; not changed here (out of scope). */}
            <Bell
              size={BELL_SIZE[variant] ?? 18}
              weight={on ? "fill" : "regular"}
              className={variant === "quiet" && !on ? "text-primary-dark" : "text-primary"}
              aria-hidden="true"
            />
            {t("updates_button.label")}
          </>
        )}
      </Pressable>
      <LoginPromptModal
        open={showLoginModal}
        reason="updates"
        // MEH-3661: signed in inside the modal — keep the intent, it turns itself on.
        onSignedIn={() => setShowLoginModal(false)}
        onClose={() => {
          clearPendingAction();
          setShowLoginModal(false);
        }}
        // MEH-3130: name THIS action — it showed the save hearts' «רוצה לשמור?».
        title={t("updates_button.login_prompt_title")}
        message={t("updates_button.login_prompt_message")}
        nextPath={nextPath}
      />
    </>
  );
}
