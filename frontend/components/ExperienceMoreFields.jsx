// @ts-check
"use client";

/**
 * Module:   ExperienceMoreFields
 * Purpose:  The two fields of the experience form that are not required, what
 *           to bring and the minimum of sign-ups, behind one closed row at the
 *           end of the form.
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
import Input from "@/components/ui/Input";
import ShowMore from "@/components/ui/ShowMore";
import Textarea from "@/components/ui/Textarea";
import SHARED from "@/lib/server-constants.json";
import { serverTextLimit } from "@/lib/server-text-limit";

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
  const filled = Boolean(String(requirements ?? "").trim()) || String(minimum ?? "") !== "";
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
