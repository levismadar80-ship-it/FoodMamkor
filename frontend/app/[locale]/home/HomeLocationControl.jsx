// @ts-check
"use client";

import { CaretDown, MapPin } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import ButtonSpinner from "@/components/ButtonSpinner";
import Pressable from "@/components/ui/Pressable";

/** A single entrance; neither a saved city nor the home page requests GPS.
 * @param {{ geoLoading?: boolean, geoActive?: boolean, cityActive?: string | null | false, userCity?: string | null, onPickCity: () => void }} props
 */
export default function HomeLocationControl({ geoLoading = false, geoActive = false, cityActive = null, userCity = null, onPickCity }) {
  const t = useTranslations("home.location");
  const city = cityActive || userCity;
  const value = geoLoading ? t("searching") : geoActive && !cityActive ? t("near_me") :
    city ? t("city_set", { city }) : t("city");
  return (
    <div role="group" aria-label={t("group_label")} className="min-w-0 flex-1 max-w-sm" data-testid="home-location-control">
      <Pressable type="button" onClick={onPickCity} aria-haspopup="dialog" aria-label={`${t("label")} ${value}`}
        data-active={cityActive || geoActive ? "" : undefined}
        data-testid="home-location-city"
        className="inline-flex w-full min-w-0 items-center gap-1.5 whitespace-nowrap px-3 min-h-touch rounded-md text-sm font-medium border border-border bg-surface text-text hover:border-primary">
        {geoLoading ? <ButtonSpinner size={16} /> : <MapPin size={16} weight="bold" aria-hidden="true" className="shrink-0" />}
        <span className="shrink-0 text-fg-muted">{t("label")}</span>
        <span className="min-w-0 truncate">{value}</span>
        <CaretDown size={12} aria-hidden="true" className="ms-auto shrink-0" />
      </Pressable>
    </div>
  );
}
