// @ts-check
"use client";

/**
 * Module:   SubmitCancelRow
 * Purpose:  The submit + cancel pair at the end of the event, experience and
 *           recipe forms, in ui/ActionRow like every other pair of actions
 *           (Sapir's button rules of 24/12/2026), so the three cannot drift
 *           apart again (MEH-4467).
 * Does NOT: submit or navigate by itself — the form and the caller do.
 * Related:  components/EventForm.jsx, components/ExperienceForm.jsx,
 *           components/RecipeForm.jsx.
 */

import { Link } from "@/i18n/navigation";
import ActionRow from "@/components/ui/ActionRow";
import Button, { buttonLook } from "@/components/ui/Button";

/**
 * Cancel is a button when `onCancel` is given, a link with `cancelHref`, else absent.
 * @param {{ submitLabel: string, disabled?: boolean, cancelLabel: string, onCancel?: () => void, cancelHref?: string }} props
 */
export default function SubmitCancelRow({
  submitLabel,
  disabled,
  cancelLabel,
  onCancel,
  cancelHref,
}) {
  return (
    <ActionRow className="pt-4">
      <Button type="submit" disabled={disabled} variant="primary" size="lg">
        {submitLabel}
      </Button>
      {onCancel ? (
        <Button type="button" variant="outlined" size="lg" onClick={onCancel}>
          {cancelLabel}
        </Button>
      ) : cancelHref ? (
        <Link href={cancelHref} className={buttonLook("outlined", "lg")}>
          {cancelLabel}
        </Link>
      ) : null}
    </ActionRow>
  );
}
