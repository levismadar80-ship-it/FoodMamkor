// @ts-check
"use client";

/**
 * Purpose: The one button on the home page that opens the location dialog; shows the picked city or «near me».
 */
import { surfaceLook } from "@/components/ui/surface-look";
import { CaretDown, MapPin } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import ButtonSpinner from "@/components/ui/ButtonSpinner";
import Pressable from "@/components/ui/Pressable";
import { useCityLabel } from "@/lib/place-names-context";

/** A single entrance; neither a saved city nor the home page requests GPS.
 * @param {{ geoLoading?: boolean, geoActive?: boolean, cityActive?: string | null | false, userCity?: string | null, onPickCity: () => void, combined?: boolean, expanded?: boolean, detailLabel?: string, daysLabel?: string, deliveryActive?: boolean, scopeLabel?: string }} props
 */
export default function HomeLocationControl({ geoLoading = false, geoActive = false, cityActive = null, userCity = null, onPickCity, combined = false, expanded = undefined, detailLabel = undefined, daysLabel = undefined, deliveryActive = false, scopeLabel = undefined }) {
  const t = useTranslations("home.location");
  const cityLabel = useCityLabel();
  const city = cityLabel(cityActive || userCity);
  const value = geoLoading ? t("searching") : geoActive && !cityActive ? t("near_me") :
    city ? t("city_set", { city }) : t("city");
  const combinedTitle = t("delivery_panel_title");
  const showValue = !combined || Boolean(city || geoActive || geoLoading);
  const context = scopeLabel || [combined ? combinedTitle : t("label"), showValue ? value : ""].filter(Boolean).join(" ");
  return (
    <div role="group" aria-label={t("group_label")} className="min-w-0 flex-1" data-testid="home-location-control">
      <Pressable type="button" onClick={onPickCity} aria-haspopup="dialog" aria-expanded={expanded} aria-label={[context, daysLabel].filter(Boolean).join(" · ")}
        data-active={cityActive || geoActive || deliveryActive ? "" : undefined}
        data-testid="home-location-city"
        className={`inline-flex w-full min-w-0 items-center gap-1.5 whitespace-nowrap px-3 min-h-touch text-sm font-medium text-text hover:border-primary ${surfaceLook("white", "row")}`}>
        {geoLoading ? <ButtonSpinner size={16} /> : <MapPin size={16} weight="bold" aria-hidden="true" className="shrink-0" />}
        {!scopeLabel && <span className="shrink-0 text-fg-muted">{combined ? combinedTitle : t("label")}</span>}
        {(scopeLabel || showValue) && <span className="min-w-0 truncate">{scopeLabel || value}{detailLabel && " · " + detailLabel}</span>}
        <CaretDown size={12} aria-hidden="true" className="ms-auto shrink-0" />
      </Pressable>
    </div>
  );
}
