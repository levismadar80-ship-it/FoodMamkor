"use client";
// @ts-check
/**
 * SocialConsentCheckbox — the optional opt-in to a post about the business on
 * Mehamakor's own Instagram and Facebook (MEH-3326, parent MEH-3324).
 *
 * Used by:  register/producer (ConsentSubmit) and the owner link (owner-invite/, claim/).
 * Does NOT: own state, or gate a submit. It is never `required`: unticked is
 *           a valid answer, and the server stores consent only when ticked.
 * Copy:     approved by Sapir 01/01/2027, both lines (the helper carries the
 *           photo rights).
 * Related:  the owner turns it off later from ContactChannelsCard (dashboard).
 *
 * @param {{ checked: boolean, onChange: (on: boolean) => void, testId?: string }} props
 */
import { useTranslations } from "next-intl";
import Checkbox from "@/components/ui/Checkbox";

export default function SocialConsentCheckbox({ checked, onChange, testId = "social-consent-checkbox" }) {
  const t = useTranslations("social_consent");
  return (
    <div>
      <Checkbox
        className="flex items-start gap-2 text-sm"
        boxClassName="mt-0.5"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        data-testid={testId}
        aria-describedby={`${testId}-helper`}
      >
        <span className="leading-relaxed text-fg-muted">{t("checkbox")}</span>
      </Checkbox>
      {/* Outside the label, so the box's name is the sentence alone and the
          helper is read once, as its description. ps-7 lines it up under the
          label text (20px box + gap-2). */}
      <p id={`${testId}-helper`} className="ps-7 text-xs text-fg-muted">
        {t("helper")}
      </p>
    </div>
  );
}
