// @ts-check
/**
 * Module:   FoundChoices
 * Purpose:  In a menu read from a photo: what was found for a dish (allergens,
 *           diets) as chips to confirm, under its title and over its note.
 * Used by:  MenuReviewRow.jsx · MenuRowAllergens.jsx
 * History:  MEH-4821 (creation, 2/1/2027).
 */
import ToggleChips from "@/components/ui/ToggleChips";

/** @param {{ id: string, title: string, note: string, value: string[], options: any[], onToggle: (code: string) => void, testIdPrefix: string, testId: string }} props */
export default function FoundChoices({ id, title, note, value, options, onToggle, testIdPrefix, testId }) {
  return (
    <div data-testid={testId}>
      <p id={id} className="mb-1 text-xs font-medium text-fg-muted">{title}</p>
      <ToggleChips tiles labelledBy={id} describedBy={`${id}-hint`} testIdPrefix={testIdPrefix} value={value} options={options} onToggle={onToggle} />
      <p id={`${id}-hint`} className="mt-1 text-xs text-fg-muted">{note}</p>
    </div>
  );
}
