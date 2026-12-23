// @ts-check
"use client";

/**
 * Module:   ExperienceMoreFields
 * Purpose:  The two fields of the experience form that are not required, what
 *           to bring and the minimum of sign-ups, behind one closed row at the
 *           end of the form.
 * Does NOT: hide a value. The row opens by itself when either field has one (an
 *           edit, a copy, a pasted post) or when the minimum has an error.
 * Related:  components/ExperienceForm.jsx,
 *           components/dashboard/ProductMoreFields.jsx (REUSES: its open rule).
 * History:  MEH-4467, 23/12/2026 (creation; the fields moved from
 *           ExperienceForm: MEH-2665 minimum).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import Input from "@/components/ui/Input";
import ShowMore from "@/components/ui/ShowMore";
import Textarea from "@/components/ui/Textarea";

const PANEL_ID = "experience-more-fields";

/**
 * @param {{
 *   requirements: string,
 *   onRequirements: (e: any) => void,
 *   minimum: string | number,
 *   onMinimum: (e: any) => void,
 *   error?: string,
 * }} props
 */
export default function ExperienceMoreFields({ requirements, onRequirements, minimum, onMinimum, error }) {
  const t = useTranslations("experiences.new");
  const [userOpen, setUserOpen] = useState(false);
  const filled = Boolean(String(requirements ?? "").trim()) || String(minimum ?? "") !== "";
  const open = userOpen || filled || Boolean(error);
  return (
    <div data-testid="experience-more">
      <ShowMore
        size="inline"
        label={t("more_toggle")}
        expanded={open}
        aria-controls={PANEL_ID}
        data-testid="experience-more-toggle"
        // While a value or an error holds it open, a tap keeps it open, so
        // clearing a field does not fold the row away under her finger.
        onClick={() => setUserOpen(filled || Boolean(error) || !open)}
      />
      <div id={PANEL_ID} hidden={!open}>
        <div className="space-y-5 pt-2">
          <Textarea
            id="experience-requirements"
            label={t("field_requirements")}
            value={requirements}
            onChange={(/** @type {any} */ e) => {
              setUserOpen(true);
              onRequirements(e);
            }}
            rows={3}
            placeholder={t("field_requirements_placeholder")}
          />
          <Input
            id="experience-min-participants"
            label={t("field_min_participants")}
            type="number"
            min="1"
            value={minimum}
            onChange={(/** @type {any} */ e) => {
              setUserOpen(true);
              onMinimum(e);
            }}
            placeholder={t("field_min_participants_placeholder")}
            helperText={t("field_min_participants_hint")}
            error={error}
          />
        </div>
      </div>
    </div>
  );
}
