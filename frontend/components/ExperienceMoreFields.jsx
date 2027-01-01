// @ts-check
"use client";

/**
 * Module:   ExperienceMoreFields
 * Purpose:  The fields of the experience form that are not required (what is
 *           included, allergens, what to bring, the minimum of sign-ups),
 *           behind one closed row at the end of the form.
 * Does NOT: hide a value on its own. The row opens by itself when a field gets
 *           one (an edit, a copy, a pasted post), and only she closes it. It
 *           stays open while the minimum has an error.
 * Related:  components/ExperienceForm.jsx,
 *           components/dashboard/ProductMoreFields.jsx (REUSES: its open rule).
 * History:  MEH-4467, 23/12/2026 (creation; the fields moved from
 *           ExperienceForm: MEH-2665 minimum).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import AllergenPicker from "@/components/AllergenPicker";
import Input from "@/components/ui/Input";
import ShowMore from "@/components/ui/ShowMore";
import Textarea from "@/components/ui/Textarea";
import SHARED from "@/lib/server-constants.json";
import FORM_LIMITS from "@/lib/server-form-constants.json";
import { serverTextLimit } from "@/lib/server-text-limit";

const PANEL_ID = "experience-more-fields";

/**
 * @param {{
 *   included: string,
 *   onIncluded: (e: any) => void,
 *   allergens: string[],
 *   onAllergens: (next: string[]) => void,
 *   requirements: string,
 *   onRequirements: (e: any) => void,
 *   minimum: string | number,
 *   onMinimum: (e: any) => void,
 *   error?: string,
 * }} props
 */
export default function ExperienceMoreFields({ included, onIncluded, allergens, onAllergens, requirements, onRequirements, minimum, onMinimum, error }) {
  const t = useTranslations("experiences.new");
  const tDetail = useTranslations("experiences.detail");
  const tProducts = useTranslations("settings.products.form");
  const filled = [included, requirements, minimum].some((v) => String(v ?? "").trim() !== "") || allergens.length > 0;
  const [userOpen, setUserOpen] = useState(filled);
  // A value that arrives later (a pasted post) opens the row; clearing it does
  // not fold the row away under her finger. Set during render, not in an effect.
  const [wasFilled, setWasFilled] = useState(filled);
  if (filled !== wasFilled) {
    setWasFilled(filled);
    if (filled) setUserOpen(true);
  }
  const open = userOpen || Boolean(error);
  return (
    <div data-testid="experience-more">
      <ShowMore
        size="inline"
        label={t("more_toggle")}
        expanded={open}
        aria-controls={PANEL_ID}
        data-testid="experience-more-toggle"
        onClick={() => setUserOpen(Boolean(error) || !open)}
      />
      <div id={PANEL_ID} hidden={!open}>
        <div className="space-y-5 pt-2">
          <Textarea
            id="experience-included"
            label={tDetail("included_title")}
            optional
            value={included}
            onChange={onIncluded}
            rows={3}
            {...serverTextLimit(FORM_LIMITS.field_max.ExperienceCreate.included)}
            placeholder={t("field_included_placeholder")}
          />
          <div>
            <p id="experience-allergens-heading" className="text-sm text-text font-medium">{tProducts("allergens_heading")}</p>
            <p className="text-xs text-fg-muted mb-2">{t("allergens_help")}</p>
            <AllergenPicker value={allergens} onChange={onAllergens} labelledBy="experience-allergens-heading" testId="experience-allergen" groupTestId="experience-allergens" />
          </div>
          <Textarea
            id="experience-requirements"
            {...serverTextLimit(SHARED.experience_requirements_max)}
            label={t("field_requirements")}
            value={requirements}
            onChange={onRequirements}
            rows={3}
            placeholder={t("field_requirements_placeholder")}
          />
          <Input
            id="experience-min-participants"
            label={t("field_min_participants")}
            type="number"
            min="1"
            value={minimum}
            onChange={onMinimum}
            placeholder={t("field_min_participants_placeholder")}
            helperText={t("field_min_participants_hint")}
            error={error}
          />
        </div>
      </div>
    </div>
  );
}
