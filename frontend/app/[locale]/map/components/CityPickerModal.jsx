// @ts-check
"use client";

import Dialog from "@/components/ui/Dialog";
import { useTranslations } from "next-intl";
import { X } from "@phosphor-icons/react";

import CitySearch from "@/components/CitySearch";
import IconButton from "@/components/ui/IconButton";
import Pressable from "@/components/ui/Pressable";
import PopularCityChips from "@/components/PopularCityChips";

/**
 * MEH-58 Phase 3: city picker overlay shown when the user toggles
 * the "משלוח אליי" chip without a saved city. Verbatim move of the
 * showCityPicker JSX from MapClient.jsx:857-874.
 *
 * Z-index z-[9000] preserved verbatim (above all map controls
 * including the chat z-[9999] / cookie z-[9998] tokens — see
 * .claude/rules/rtl.md → "Map z-index tokens").
 *
 * The close button sits at logical `end-2` (MEH-1687 / rtl.md § "Close
 * buttons mirror to the inline-END"): the X mirrors to the end of the
 * reading direction and the heading reserves `pe-14` for it. The modal
 * content is in normal RTL flow; only the map canvas overlays need
 * physical positioning.
 */
// MEH-4467: the popular-city buttons come from PopularCityChips, the one copy
// LocationModal also renders.
export default function CityPickerModal({ open, onClose, onSelectCity }) {
  const t = useTranslations();

  // MEH-230 / MEH-3093 / MEH-3096: focus return, Tab trap and Escape come
  // from ui/Dialog.
  if (!open) return null;
  return (
    <Dialog labelledBy="city-picker-title" size="sm" onClose={onClose} className="relative">
        <IconButton onClick={onClose} className="absolute top-2 end-2 w-11 h-11 rounded-full hover:bg-green-50 flex items-center justify-center text-fg-muted" label={t("common.aria.close")}>
          <X size={20} weight="bold" />
        </IconButton>
        <h3 id="city-picker-title" className="font-headline-md text-lg font-bold text-text mb-1 pe-14">{t("map.city_picker.heading")}</h3>
        <p className="text-fg-muted text-sm mb-4">{t("map.city_picker.subheading")}</p>
        <PopularCityChips onPick={onSelectCity} className="mb-4" grid />
        <CitySearch id="city-picker-search" label={t("map.city_picker.other.label")} value="" onChange={(v) => { if (v.trim()) onSelectCity(v.trim()); }} placeholder={t("map.city_picker.other.placeholder")} />
        <Pressable type="button" onClick={onClose} className="w-full mt-3 flex items-center justify-center text-sm text-fg-muted hover:text-text transition-colors min-h-touch px-4 py-3">{t("map.city_picker.skip")}</Pressable>
    </Dialog>
  );
}
