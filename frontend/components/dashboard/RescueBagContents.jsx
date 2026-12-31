// @ts-check
"use client";
/**
 * Module:   RescueBagContents
 * Purpose:  What buyers read about a bag before they reserve it: the usual
 *           items, and the allergens the business declares.
 * Does NOT: save. RescueTab holds the two values: the settings row saves them
 *           with its own button, the publish form with the publish itself.
 * Related:  components/dashboard/RescueSettings.jsx · RescuePublishForm.jsx ·
 *           components/AllergenPicker.jsx (MEH-3610)
 * History:  MEH-4480 (taken out of RescueTab.jsx).
 */
import { useTranslations } from "next-intl";
import AllergenPicker from "@/components/AllergenPicker";
import FieldHelpLabel from "@/components/FieldHelpLabel";
import Input from "@/components/ui/Input";
import { Link as LocaleLink } from "@/i18n/navigation";
import { uiNames } from "@/components/ui/UiNames";

/** @typedef {{ items: string, allergens: string[], setItems: (v: string) => void, setAllergens: (v: string[]) => void }} BagContents */

/** @param {{ contents: BagContents }} props */
export function BagItemsField({ contents }) {
  const t = useTranslations("rescue.dashboard");
  return (
    <div data-testid="rescue-items-section">
      <FieldHelpLabel htmlFor="rescue-items" helpId="rescue-items-about" label={t("items_title")} help={t("items_help")} testId="rescue-items-help" />
      <Input id="rescue-items" aria-describedby="rescue-items-about" inline size="md" value={contents.items} onChange={(e) => contents.setItems(e.target.value)} data-testid="rescue-items-input" className="w-full" />
    </div>
  );
}

/**
 * MEH-2752: what this business declares about ITS bag. Nothing ticked is «not
 * declared», never «contains none»; buyers always see the fixed «ask at
 * pickup» line whatever is marked here.
 * @param {{ contents: BagContents }} props
 */
export function BagAllergensField({ contents }) {
  const t = useTranslations("rescue.dashboard");
  return (
    <div>
      <p className="text-sm font-medium text-text">
        <span id="rescue-allergens-heading">{t("allergens_title")}</span>
        {contents.allergens.length > 0 && (
          <span className="text-fg-muted font-normal" data-testid="rescue-allergens-count">
            {" · "}
            {t("allergens_count", { count: contents.allergens.length })}
          </span>
        )}
      </p>
      <p className="mt-1 mb-2 text-sm text-fg-muted">{uiNames(t("allergens_help"))}</p>
      <AllergenPicker value={contents.allergens} onChange={contents.setAllergens} labelledBy="rescue-allergens-heading" testId="rescue-allergen" groupTestId="rescue-allergens-group" />
    </div>
  );
}

/** MEH-3593: «הוראות איסוף» belong to the pickup point, so they are written with the address. */
export function PickupNotePointer() {
  const t = useTranslations("rescue.dashboard");
  return (
    <p className="text-sm text-fg-muted" data-testid="rescue-pickup-note-pointer">
      {t("pickup_note_pointer")}{" "}
      <LocaleLink href="/producer/dashboard/edit#locations" className="text-primary underline">
        {t("pickup_note_pointer_link")}
      </LocaleLink>
    </p>
  );
}
