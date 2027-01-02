// @ts-check
"use client";

/**
 * Module:   PersonalMatchSheet
 * Purpose:  The «התאמה אישית» quiz: four short questions (diet, allergy,
 *           settlement, delivery or pickup) whose answers re-order /producers
 *           and the cards of /surprise, so what matches comes first. Copy approved word for word
 *           by Sapir 6/12/2026.
 * Does NOT: store or fetch (lib/personal-match.js and ProducersClient.jsx do);
 *           give nutrition advice; hide a business.
 * Related:  components/ui/Dialog.jsx (the modal shell), components/CitySearch.jsx,
 *           components/ui/PillChoice.jsx.
 * History:  MEH-4360 (creation).
 */

import { useId, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";

import Dialog from "@/components/ui/Dialog";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import PillChoice from "@/components/ui/PillChoice";
import { allergenOptions } from "@/lib/allergen-icons";
import { chipIcon } from "@/lib/chip-icons";
import { wayIcon } from "@/lib/fulfillment-icons";
import ToggleChips from "@/components/ui/ToggleChips";
import WindowHead from "@/components/ui/WindowHead";
import CitySearch from "@/components/CitySearch";
import MoreAllergens from "@/components/MoreAllergens";
import {
  ALLERGEN_OPTIONS,
  COMMON_ALLERGENS,
  DIET_OPTIONS,
  RECEIVE_OPTIONS,
  emptyProfile,
} from "@/lib/personal-match";

/** @typedef {import("@/lib/personal-match").Profile} Profile */

/**
 * Words the site already has keep their one key (messages-hygiene guard), from
 * namespaces /producers already loads: the diet names are the filter chips'
 * (filter_axes), «איסוף עצמי» the map card's, «סגירה» the order sheet's. The
 * allergen names stay under producers.personal_match: their only other home
 * is the owner's product form (settings), which this page does not load.
 */
const DIET_AXIS = { vegan: "vegan_all", vegetarian: "vegetarian_all", gluten_free: "gluten_free", lactose_free: "lactose_free" };

const MORE_ALLERGENS = ALLERGEN_OPTIONS.filter((code) => !COMMON_ALLERGENS.includes(code));

/**
 * @param {{ allergens: string[], onChange: (next: string[]) => void, label: string }} props
 */
function AllergenChoice({ allergens, onChange, label }) {
  const t = useTranslations("producers.personal_match");
  const questionId = useId();
  /** @param {string} code */
  const toggled = (code) =>
    allergens.includes(code) ? allergens.filter((c) => c !== code) : [...allergens, code];
  const choice = {
    tiles: true,
    labelledBy: questionId,
    testIdPrefix: "personal-match-allergen",
    value: allergens.length ? allergens : ["none"],
    onToggle: (/** @type {string} */ code) => onChange(code === "none" ? [] : toggled(code)),
  };
  /** @param {string[]} codes */
  const optionsOf = (codes) => allergenOptions(codes, (code) => t(`allergen.${code}`));
  return (
    <div data-testid="personal-match-allergens">
      <p id={questionId} className="text-sm font-medium text-text m-0 mb-2">{label}</p>
      {/* «אין» clears the rest; it is the answer when nothing is picked. */}
      <ToggleChips {...choice} options={optionsOf([...COMMON_ALLERGENS, "none"])} />
      <MoreAllergens testId="personal-match-more-allergens" picked={allergens.filter((c) => MORE_ALLERGENS.includes(c)).length}>
        <ToggleChips {...choice} options={optionsOf(MORE_ALLERGENS)} />
      </MoreAllergens>
    </div>
  );
}

/**
 * @param {{ open: boolean, profile: Profile | null, onApply: (p: Profile) => void, onClear: () => void, onClose: () => void }} props
 */
export default function PersonalMatchSheet({ open, profile, onApply, onClose, onClear }) {
  const t = useTranslations("producers.personal_match");
  const tr = useTranslations();
  const titleId = useId();
  // The caller mounts the sheet on each opening, so it starts from what is
  // saved, never from an abandoned draft.
  const [draft, setDraft] = useState(() => profile ?? emptyProfile());
  if (!open || typeof document === "undefined") return null;

  /** @param {Partial<Profile>} patch */
  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const dietOptions = DIET_OPTIONS.map((v) => ({
    value: v,
    icon: v ? chipIcon(v) : allergenOptions(["none"], String)[0].icon,
    label: DIET_AXIS[v] ? tr(`filter_axes.${DIET_AXIS[v]}.label`) : t(`diet.${v || "none"}`),
  }));
  const receiveOptions = RECEIVE_OPTIONS.map((v) => ({
    value: v,
    icon: wayIcon(v),
    label: v === "pickup" ? tr("map.producer_card.fulfillment.pickup") : t(`receive.${v}`),
  }));

  return createPortal(
    <Dialog mobileSheet
      open
      onClose={onClose}
      labelledBy={titleId}
      as="form"
      onSubmit={(e) => {
        e.preventDefault();
        onApply(draft);
      }}
      testId="personal-match-sheet"
      closeOnBackdrop={false}
    >
      <WindowHead id={titleId} title={t("title")} onClose={onClose} closeLabel={tr("producer.detail.order_sheet.close")} closeTestId="personal-match-close" className="mb-5">{t("intro")}</WindowHead>
      <div className="space-y-6">
        <PillChoice
          layout="tiles"
          label={t("q_diet")}
          value={draft.diet}
          options={dietOptions}
          onChange={(diet) => set({ diet })}
          testId="personal-match-diet"
        />
        <div>
          <AllergenChoice
            label={t("q_allergy")}
            allergens={draft.allergens}
            onChange={(allergens) => set({ allergens })}
          />
          {draft.allergens.length > 0 && (
            <p className="text-xs text-fg-muted mt-2" data-testid="personal-match-allergen-note">{t("allergen_note")}</p>
          )}
        </div>
        <CitySearch
          value={draft.city}
          onChange={(city) => set({ city })}
          label={t("q_city")}
          labelVisible
          id="personal-match-city"
          suggestSavedCity
        />
        <PillChoice
          layout="tiles"
          label={t("q_receive")}
          value={draft.receive}
          options={receiveOptions}
          onChange={(receive) => set({ receive })}
          testId="personal-match-receive"
        />
      </div>
      <ActionRow className="mt-6">
        <Button type="submit" data-testid="personal-match-apply">{t("show")}</Button>
        {profile && (
          <Button variant="ghost" onClick={onClear} data-testid="personal-match-clear">{t("clear")}</Button>
        )}
      </ActionRow>
    </Dialog>,
    document.body,
  );
}
