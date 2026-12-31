// @ts-check
/**
 * Module:   ExperienceWhenField
 * Purpose:  «מתי זה קורה?» on the experience form: one date, several dates,
 *           or «בתיאום מראש» (no date; interested visitors leave details).
 * Does NOT: hold the one-date inputs or the course list — ExperienceForm
 *           renders those under «תאריך אחד»; the dates list is
 *           ExperienceSessionsField.
 * Related:  backend/app/routers/experiences.py::_by_arrangement_create,
 *           _by_arrangement_edit (what the API does with each mode).
 * History:  MEH-4020 (creation; replaces the «החוויה חוזרת» checkbox).
 */
import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import SHARED from "@/lib/server-form-constants.json";
import { serverTextLimit } from "@/lib/server-text-limit";

/** @typedef {"single" | "many" | "by_arrangement"} WhenMode */

/** @type {{ value: WhenMode, key: string }[]} */
const MODES = [
  { value: "single", key: "when_single" },
  { value: "many", key: "when_many" },
  { value: "by_arrangement", key: "when_by_arrangement" },
];

/**
 * The mode a form state is in.
 * @param {{ by_arrangement?: boolean, is_recurring?: boolean }} form
 * @returns {WhenMode}
 */
export function whenMode(form) {
  if (form.by_arrangement) return "by_arrangement";
  return form.is_recurring ? "many" : "single";
}

/**
 * The form fields a mode sets. A course is one-date only (the server refuses
 * a recurring course), so leaving «תאריך אחד» drops it.
 * @param {WhenMode} mode
 */
export function fieldsForMode(mode) {
  if (mode === "by_arrangement") return { by_arrangement: true, is_recurring: true, is_course: false };
  if (mode === "many") return { by_arrangement: false, is_recurring: true, is_course: false };
  return { by_arrangement: false, is_recurring: false };
}

/**
 * @param {{
 *   mode: WhenMode,
 *   onMode: (mode: WhenMode) => void,
 *   usualDays: string,
 *   onUsualDays: (value: string) => void,
 * }} props
 */
export default function ExperienceWhenField({ mode, onMode, usualDays, onUsualDays }) {
  const t = useTranslations("experiences.new");
  return (
    <div data-testid="experience-when">
      <span id="experience-when-label" className="block text-sm font-medium text-text mb-1">
        {t("when_label")}
      </span>
      <div className="flex flex-wrap gap-2" role="group" aria-labelledby="experience-when-label">
        {MODES.map((m) => (
          <Button
            key={m.value}
            size="sm"
            variant={mode === m.value ? "primary" : "outlined"}
            aria-pressed={mode === m.value}
            onClick={() => onMode(m.value)}
            data-testid={`experience-when-${m.value}`}
          >
            {t(m.key)}
          </Button>
        ))}
      </div>
      {mode === "by_arrangement" && (
        <div className="mt-2 space-y-2">
          <p className="text-sm text-fg-muted" data-testid="experience-by-arrangement-hint">
            {t("by_arrangement_hint")}
          </p>
          <Input
            id="experience-usual-days"
            {...serverTextLimit(SHARED.field_max.ExperienceCreate.recurring_schedule)}
            label={t("usual_days_label")}
            type="text"
            value={usualDays}
            onChange={(e) => onUsualDays(e.target.value)}
            placeholder={t("usual_days_placeholder")}
          />
        </div>
      )}
    </div>
  );
}
