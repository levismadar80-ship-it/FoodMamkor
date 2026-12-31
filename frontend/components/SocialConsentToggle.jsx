"use client";
// @ts-check
/**
 * SocialConsentToggle — the owner's on/off for a post about her business on
 * Mehamakor's Instagram and Facebook (MEH-3326, parent MEH-3324).
 *
 * Where:    dashboard edit, ContactChannelsCard, under the Instagram field.
 * Does:     reads GET /producers/me/social-consent, writes PUT on each tap
 *           (a switch takes effect at once, ui/Switch.jsx). Turning it off
 *           also cancels a post still waiting in the queue (server side).
 * Does NOT: join the card's «שמירה» — it saves on its own, like a setting.
 * States:   loading → nothing rendered, the row's height reserved · on · off ·
 *           a failed read shows an error and no switch (never a false «off»)
 *           · a failed write reverts and shows the card's own save error.
 * Copy:     the switch label and, under it, the same approved helper line
 *           as the box (photos only to promote the business, rights).
 */
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import Switch from "@/components/ui/Switch";
import InlineMessage from "@/components/ui/InlineMessage";
import ListLoadError from "@/components/ui/ListLoadError";
import {
  GetMySocialConsentProducersMeSocialConsentGetResponse as Read,
  SetMySocialConsentProducersMeSocialConsentPutResponse as Saved,
} from "@/lib/generated/api.zod";

const ID = "social-consent-toggle";

export default function SocialConsentToggle() {
  const t = useTranslations("social_consent");
  const tCard = useTranslations("dashboard.producer.contact_channels");
  const tFailed = useTranslations("dashboard.producer.section_errors");
  const [on, setOn] = useState(/** @type {boolean | null} */ (null));
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));

  useEffect(() => {
    let live = true;
    api
      .get("/producers/me/social-consent")
      .then((response) => live && setOn(Read.parse(response.data).on))
      // A failed read is not an «off»: show the error, hide the switch.
      .catch(() => live && setLoadFailed(true));
    return () => {
      live = false;
    };
  }, [attempt]);

  const retry = () => {
    setLoadFailed(false);
    setAttempt((n) => n + 1);
  };

  const toggle = async () => {
    if (on === null || saving) return;
    const next = !on;
    setOn(next);
    setSaving(true);
    setError(null);
    try {
      const response = await api.put("/producers/me/social-consent", { on: next });
      setOn(Saved.parse(response.data).on);
    } catch (error_) {
      setOn(!next);
      setError(detailToMessage(error_?.response?.data?.detail) || tCard("save_error"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-11" data-testid={`${ID}-row`}>
      {on !== null && (
        <div className="flex items-center justify-between gap-3 py-1">
          <span id={ID} className="text-sm text-text">{t("toggle")}</span>
          <Switch
            checked={on}
            disabled={saving}
            aria-labelledby={ID}
            aria-describedby={`${ID}-helper`}
            onClick={toggle}
            data-testid={ID}
          />
        </div>
      )}
      {on !== null && (
        <p id={`${ID}-helper`} className="text-xs text-fg-muted">
          {t("helper")}
        </p>
      )}
      {loadFailed && <ListLoadError inline message={tFailed("tools")} onRetry={retry} testId={`${ID}-load-error`} />}
      {error && <InlineMessage>{error}</InlineMessage>}
    </div>
  );
}
