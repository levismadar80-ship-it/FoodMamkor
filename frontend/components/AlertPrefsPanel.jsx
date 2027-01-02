// @ts-check
"use client";

/**
 * MEH-54: Alert preference panel shown after a producer is favorited.
 * Allows users to choose which notifications to receive and opt in to push.
 */

import { useEffect, useId, useState } from "react";
import { ShoppingBagOpen, Bell, BellSlash, Check, Confetti, CookingPot, Handbag, Megaphone, Truck, UsersThree, WhatsappLogo } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { putFavoriteAlerts } from "@/lib/favorite-save";
import { showToast } from "@/lib/toast";
import { useAuth } from "@/lib/auth-context";
import PhoneVerifyCard from "@/components/PhoneVerifyCard";
import { errorMessage } from "@/lib/errors";
import { validateIsraeliPhone } from "@/lib/validators";
import Button from "@/components/ui/Button";
import { surfaceLook } from "@/components/ui/surface-look";
import Box from "@/components/ui/Box";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import Switch from "@/components/ui/Switch";
import { SkeletonRows } from "@/components/Skeleton";
import { rescueBagsEnabled } from "@/lib/rescue";
import PhoneField from "@/components/ui/PhoneField";
import ListLoadError from "@/components/ui/ListLoadError";
import Pressable from "@/components/ui/Pressable";

const DEFAULT_PREFS = {
  notify_new_event: true,
  notify_new_product: true,
  notify_delivery_area: true,
  // MEH-1361: 4th alert type — new recipe published by the producer.
  notify_new_recipe: true,
  // MEH-2828: 5th alert type — the business opens a group buy.
  notify_new_group_buy: true,
  // MEH-3117: 6th alert type — the business publishes rescue bags for today.
  notify_new_rescue: true,
  // MEH-4569: 7th alert type — the business writes an update on its page.
  notify_new_post: true,
  whatsapp_opt_in: false,
};

export default function AlertPrefsPanel({ producerId, producerName, onClose, inWindow = false }) {
  const t = useTranslations("sweep_tail.alert_prefs");
  const tError = useTranslations("error");
  const headingId = useId();
  const { user, updateProfile, refreshUser } = useAuth();
  const [prefs, setPrefs] = useState(null);
  const [loading, setLoading] = useState(true);
  // A failed read is not «no choices yet»: Save sends every choice, so saving
  // the defaults would erase the stored ones. No form until the read succeeds.
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [pushStatus, setPushStatus] = useState("unknown"); // unknown | granted | denied | unsupported
  // MEH-1191: just-in-time phone collection when opting into WhatsApp alerts.
  const [showPhoneField, setShowPhoneField] = useState(false);
  const [phoneInput, setPhoneInput] = useState("");
  const [phoneSaving, setPhoneSaving] = useState(false);
  const hasPhone = !!(user?.phone && user.phone.trim());
  const phoneValid = validateIsraeliPhone(phoneInput.trim());

  useEffect(() => {
    if (!producerId) return;
    api
      .get(`/users/me/favorites/${producerId}/alerts`)
      .then((r) => {
        if (r.data.enabled) {
          setPrefs({
            notify_new_event: r.data.notify_new_event,
            notify_new_product: r.data.notify_new_product,
            notify_delivery_area: r.data.notify_delivery_area,
            notify_new_recipe: r.data.notify_new_recipe,
            notify_new_group_buy: r.data.notify_new_group_buy,
            notify_new_rescue: r.data.notify_new_rescue,
            notify_new_post: r.data.notify_new_post,
            whatsapp_opt_in: r.data.whatsapp_opt_in,
          });
        } else {
          setPrefs({ ...DEFAULT_PREFS });
        }
      })
      .catch((err) => setLoadError(errorMessage(err, tError)))
      .finally(() => setLoading(false));
  }, [producerId, attempt, tError]);

  useEffect(() => {
    // MEH-1326: gate the push button on a server-provided VAPID key. With no
    // key configured, Web Push can never deliver, so we keep pushStatus at
    // "unsupported" (button not rendered) rather than showing a dead promise.
    let alive = true;
    (async () => {
      const { getVapidPublicKey } = await import("@/lib/push");
      const key = await getVapidPublicKey();
      if (!alive) return;
      if (!key || !("Notification" in window)) {
        setPushStatus("unsupported");
        return;
      }
      setPushStatus(Notification.permission === "granted" ? "granted" : "prompt");
    })().catch(() => {
      // The code did not download (lost network): no button, as with no key.
      if (alive) setPushStatus("unsupported");
    });
    return () => {
      alive = false;
    };
  }, []);

  const retry = () => {
    setLoadError("");
    setLoading(true);
    setAttempt((n) => n + 1);
  };

  const toggle = (key) => {
    // MEH-1191: turning WhatsApp ON without a phone → collect it just-in-time
    // rather than saving an opt-in that fire_alerts can never deliver. The
    // toggle does NOT flip until a valid phone is saved.
    if (key === "whatsapp_opt_in" && !prefs.whatsapp_opt_in && !hasPhone) {
      setPhoneInput("");
      setShowPhoneField(true);
      return;
    }
    setPrefs((p) => ({ ...p, [key]: !p[key] }));
  };

  const enablePush = async () => {
    const push = await import("@/lib/push").catch(() => /* null: the next line shows the generic error toast */ null);
    if (!push) {
      showToast.error(tError("generic"));
      return;
    }
    const { requestPushPermission, subscribeToPush } = push;
    const granted = await requestPushPermission();
    if (!granted) {
      setPushStatus("denied");
      showToast.error(t("push_denied_toast"));
      return;
    }
    const sub = await subscribeToPush();
    if (!sub) {
      // Allowed, but the browser's push service refused (lib/push.js reports
      // why): nothing would be saved, so the button stays for another try.
      showToast.error(tError("generic"));
      return;
    }
    setPushStatus("granted");
    // Save subscription immediately so it persists on next save
    setPrefs((p) => ({ ...p, _push_subscription: sub }));
  };

  const save = async (override) => {
    if (!prefs) return;
    setSaving(true);
    try {
      // MEH-1191: `override` lets savePhoneAndEnable persist whatsapp_opt_in=true
      // in the same interaction without waiting on the async setPrefs to flush.
      const effective = { ...prefs, ...(override || {}) };
      let push_subscription = prefs._push_subscription || null;
      if (!push_subscription && pushStatus === "granted") {
        const { subscribeToPush } = await import("@/lib/push");
        push_subscription = await subscribeToPush();
        // Allowed in the browser but never stored here, and the push service
        // refused again: the other choices still save, and the panel stops
        // saying «פעיל» and offers the button.
        if (!push_subscription && !prefs.has_push) setPushStatus("prompt");
      }
      await putFavoriteAlerts(producerId, {
        notify_new_event: effective.notify_new_event,
        notify_new_product: effective.notify_new_product,
        notify_delivery_area: effective.notify_delivery_area,
        notify_new_recipe: effective.notify_new_recipe,
        notify_new_group_buy: effective.notify_new_group_buy,
        // Sent only where its row is shown; otherwise the API default holds.
        ...(rescueBagsEnabled() ? { notify_new_rescue: effective.notify_new_rescue } : {}),
        notify_new_post: effective.notify_new_post,
        whatsapp_opt_in: effective.whatsapp_opt_in,
        push_subscription,
      });
      showToast.success(t("save_success_toast"), { icon: <Check size={18} /> });
      onClose?.();
    } catch {
      showToast.error(t("save_error_toast"));
    } finally {
      setSaving(false);
    }
  };

  // MEH-1191: save the just-collected phone (reusing PATCH /users/me from
  // MEH-1190), flip the toggle ON, and persist the opt-in — one interaction.
  const savePhoneAndEnable = async () => {
    if (!phoneValid) return;
    setPhoneSaving(true);
    try {
      await updateProfile({ phone: phoneInput.trim() });
      setPrefs((p) => ({ ...p, whatsapp_opt_in: true }));
      setShowPhoneField(false);
      setPhoneInput("");
      await save({ whatsapp_opt_in: true });
    } catch {
      showToast.error(t("save_error_toast"));
    } finally {
      setPhoneSaving(false);
    }
  };

  const cancelPhone = () => {
    setShowPhoneField(false);
    setPhoneInput("");
  };

  if (loading) {
    return (
      <SkeletonRows count={4} rowClassName="py-2" className={inWindow ? "" : `${surfaceLook("white", "row")} p-4`} label={t("loading")} />
    );
  }

  const toggleRow = (key, label, Icon) => (
    <label key={key} className="flex items-center justify-between gap-3 py-2 cursor-pointer select-none">
      <span className="flex items-center gap-2 text-sm text-text">
        <Icon size={18} className="text-primary" aria-hidden="true" />
        {label}
      </span>
      <Switch
        checked={prefs[key]}
        onClick={() => toggle(key)}
      />
    </label>
  );

  // In a window (AlertPrefsWindow) the title, the X and the box are the window's.
  const Box = inWindow ? "div" : Card;
  return (
    <Box
      // MEH-2199: a labelled GROUP, which is what this is. The panel is inline
      // and always visible — no modal semantics, no focus trap, no way out,
      // because it needs none. It used to claim the dialog role, which tells a
      // screen reader to expect all three. aria-labelledby is valid here, so
      // the accessible name is unchanged.
      //
      // The inverse of the rest of MEH-2199: the other five surfaces gained the
      // behaviour their role promised; this one sheds a role it never meant.
      role="group"
      aria-labelledby={inWindow ? undefined : headingId}
      aria-label={inWindow ? t("heading") : undefined}
      className={inWindow ? "space-y-3" : "space-y-3 shadow-sm max-h-[70vh] overflow-y-auto"}
    >
      {!inWindow && <div className="flex items-center justify-between gap-2">
        {/* MEH-1359: the fixed "הודיעו לי כש…" label (+ bell) stays shrink-0 so it
            never truncates; only the business name ellipsizes, with a title
            attribute exposing the full name on hover. */}
        <Heading level={3} size={5}
          id={headingId}
          className="flex items-center gap-1.5 min-w-0"
        >
          <Bell size={16} weight="fill" className="text-primary shrink-0" aria-hidden="true" />
          <span className="shrink-0">{t("heading")}</span>
          <span className="font-normal text-fg-muted truncate own-direction min-w-0" title={producerName}>
            ({producerName})
          </span>
        </Heading>
        {/* MEH-1359: exactly one dismissal affordance at a time — while the phone
            sub-field is open its own × is the active one, so hide the header ×. */}
        {onClose && !showPhoneField && (
          <Pressable
            onClick={onClose}
            className="tap-area text-fg-muted hover:text-text text-lg leading-none shrink-0"
            aria-label={t("close_aria")}
          >
            ×
          </Pressable>
        )}
      </div>}

      {loadError && <ListLoadError message={loadError} onRetry={retry} testId="alert-prefs-error" className="py-2" />}

      {prefs && !loadError && (<>
      {/* MEH-1407: group A — WHAT to notify about (the alert-type toggles). */}
      <div>
        <p className="text-xs font-semibold text-fg-muted mb-1">{t("group_what")}</p>
        <div className="divide-y divide-border/40">
          {toggleRow("notify_new_event", t("row_new_event"), Confetti)}
          {toggleRow("notify_new_product", t("row_new_product"), Handbag)}
          {toggleRow("notify_delivery_area", t("row_delivery_area"), Truck)}
          {toggleRow("notify_new_recipe", t("row_new_recipe"), CookingPot)}
          {toggleRow("notify_new_group_buy", t("row_new_group_buy"), UsersThree)}
          {/* MEH-3117: only where the pilot is on — no toggle for a feature
              the site does not show (off in production by default). */}
          {rescueBagsEnabled() && toggleRow("notify_new_rescue", t("row_new_rescue"), ShoppingBagOpen)}
          {toggleRow("notify_new_post", t("row_new_post"), Megaphone)}
        </div>
      </div>

      {/* MEH-1407: group B — HOW to receive (channels: WhatsApp opt-in + push). */}
      <div>
        <p className="text-xs font-semibold text-fg-muted mb-1">{t("group_how")}</p>
        <div className="space-y-2">
          {toggleRow("whatsapp_opt_in", t("row_whatsapp_opt_in"), WhatsappLogo)}

          {showPhoneField && (
            <Box tone="tint" corner="field" className="p-3 space-y-2">
              <PhoneField
                size="sm"
                autoComplete="tel"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                label={t("phone_required_prompt")}
              />
              {/* MEH-1359: the save button is disabled until the phone is valid — say
                  why, so the greyed-out state isn't an unexplained dead end. */}
              {!phoneValid && !phoneSaving && (
                <p className="text-xs text-fg-muted">{t("phone_helper")}</p>
              )}
              <div className="flex items-center gap-2">
                <Button
                  onClick={savePhoneAndEnable}
                  disabled={!phoneValid || phoneSaving}
                  variant="primary" size="sm" className="flex-1"
                >
                  {phoneSaving ? t("saving") : t("phone_save_cta")}
                </Button>
                <Pressable
                  onClick={cancelPhone}
                  className="tap-area text-fg-muted hover:text-text text-lg leading-none px-2 py-2"
                  aria-label={t("close_aria")}
                >
                  ×
                </Pressable>
              </div>
            </Box>
          )}

          {/* MEH-3302 (D14): WhatsApp alerts go only to a verified phone. The
              opt-in stays on; until she verifies, say they are paused (string
              19) and offer the code right here (string 13). */}
          {prefs.whatsapp_opt_in && hasPhone && user && !user.whatsapp_ready && !showPhoneField && (
            <div data-testid="whatsapp-paused">
              <PhoneVerifyCard
                variant="user"
                title={t("whatsapp_paused")}
                description={t("whatsapp_verify_description")}
                onVerified={() => refreshUser?.()}
              />
            </div>
          )}

          {(pushStatus === "prompt" || pushStatus === "denied") && (
            <Button
              onClick={enablePush}
              disabled={pushStatus === "denied"}
              variant="outlined" size="sm" className="w-full"
            >
              {pushStatus === "denied" ? (
                <>
                  <BellSlash size={14} aria-hidden="true" />
                  {t("push_blocked")}
                </>
              ) : (
                <>
                  <Bell size={14} aria-hidden="true" />
                  {t("push_enable")}
                </>
              )}
            </Button>
          )}

          {pushStatus === "granted" && (
            <p className="text-xs text-primary flex items-center gap-1">
              <Bell size={12} weight="fill" aria-hidden="true" />
              {t("push_active")}
            </p>
          )}

          {/* MEH-2526: alert types without a delivery channel deliver nothing --
              fire_alerts only sends Web Push or WhatsApp. Say so while neither
              is chosen (granted push permission counts: save() subscribes). */}
          {/* Gated on a RESOLVED push status: while it is still "unknown" a
              user who already granted push would see the warning flash. */}
          {!prefs.whatsapp_opt_in && pushStatus !== "unknown" && pushStatus !== "granted" && (
            <p className="text-xs text-text" data-testid="alert-channel-required">
              {t("channel_required")}
            </p>
          )}
        </div>
      </div>

      <Button
        onClick={() => save()}
        disabled={saving}
        variant="primary" size="sm" className="w-full"
      >
        {saving ? t("saving") : t("save_cta")}
      </Button>
      </>)}
    </Box>
  );
}
