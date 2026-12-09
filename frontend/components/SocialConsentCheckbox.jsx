"use client";
// @ts-check
/**
 * SocialConsentCheckbox — the optional opt-in to a post about the business on
 * Mehamakor's own Instagram and Facebook (MEH-3326, parent MEH-3324).
 *
 * Used by:  register/producer (ConsentSubmit) and claim (ClaimClient).
 * Does NOT: own state, or gate a submit. It is never `required`: unticked is
 *           a valid answer, and the server stores consent only when ticked.
 * Copy:     approved by Sapir 15/11 (box) and 09/12 (helper line, photo rights).
 * Related:  the owner turns it off later from ContactChannelsCard (dashboard).
 *
 * @param {{ checked: boolean, onChange: (on: boolean) => void, testId?: string }} props
 */
import { useTranslations } from "next-intl";
import Checkbox from "@/components/ui/Checkbox";

export default function SocialConsentCheckbox({ checked, onChange, testId = "social-consent-checkbox" }) {
  const t = useTranslations("social_consent");
  return (
    <Checkbox
      className="flex items-start gap-2 text-sm"
      boxClassName="mt-0.5"
      checked={checked}
      onChange={(event) => onChange(event.target.checked)}
      data-testid={testId}
      aria-describedby={`${testId}-helper`}
    >
      <span className="leading-relaxed text-fg-muted">
        {t("checkbox")}
        <span id={`${testId}-helper`} className="mt-1 block text-xs text-fg-muted">
          {t("helper")}
        </span>
      </span>
    </Checkbox>
  );
}
