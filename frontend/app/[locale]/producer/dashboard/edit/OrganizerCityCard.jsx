// @ts-check
"use client";

/**
 * Module:   OrganizerCityCard
 * Purpose:  An organizer changes the city shown on her public page.
 * Touches:  PUT /producers/me { city } — accepted for kind='organizer' only
 *           (producer_me.py _apply_organizer_city).
 * Does NOT: edit a business's city — that follows the primary location row
 *           (LocationsEditor.jsx), and the same PUT ignores `city` for a
 *           business. Mounted in the «קשר» group for organizers only (page.js).
 * Related:  app/[locale]/organizers/[slug]/page.js (where the city shows),
 *           RegisterProducerClient.jsx (the same CitySearch at registration).
 * History:  MEH-2475 (creation).
 */
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import CitySearch from "@/components/CitySearch";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import { useSeen } from "@/lib/use-seen";
import { showToast } from "@/lib/toast";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import { uiNames } from "@/components/ui/UiNames";

/** @param {{ profile?: any, onSave?: any, reportDirty?: (key: string, dirty: boolean) => void }} props */
export default function OrganizerCityCard({ profile, onSave, reportDirty = () => {} }) {
  const t = useTranslations("dashboard.producer.organizer_city");
  const seen = useSeen(profile); // MEH-3625
  const [city, setCity] = useState(profile.city || "");
  const [savedCity, setSavedCity] = useState(profile.city || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const trimmed = city.trim();
  const dirty = trimmed !== savedCity.trim();
  useEffect(() => {
    reportDirty("organizerCity", dirty);
    return () => reportDirty("organizerCity", false);
  }, [dirty, reportDirty]);

  const save = async () => {
    if (!dirty || !trimmed) return;
    setSaving(true);
    setError("");
    try {
      const payload = { city: trimmed };
      seen.saved(payload, await api.put("/producers/me", seen.add(payload)));
      setSavedCity(trimmed);
      // MEH-4467: a town she typed while the save was on its way stays.
      setCity((now) => (now === city ? trimmed : now));
      onSave({ city: trimmed });
      showToast.success(t("saved"));
    } catch (err) {
      setError(detailToMessage(err?.response?.data?.detail) || t("error"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3" data-testid="organizer-city-card">
      <CitySearch
        id="organizer-city"
        labelVisible
        label={t("label")}
        placeholder={t("label")}
        value={city}
        onChange={(v) => setCity(v)}
      />
      <p className="text-xs text-fg-muted">{t("hint")}</p>
      {error && (
        <InlineMessage>
          {uiNames(error)}
        </InlineMessage>
      )}
      <Button
        type="button"
        onClick={save}
        disabled={!dirty || !trimmed || saving}
        variant="primary" size="sm"
      >
        {saving ? t("saving") : t("save")}
      </Button>
    </div>
  );
}
