// @ts-check
"use client";

/**
 * Module:   SubmitCancelRow
 * Purpose:  The submit + cancel pair at the end of the event and experience
 *           forms, so the two cannot drift apart again (MEH-4467).
 * Does NOT: submit or navigate by itself — the form and the caller do.
 * Related:  components/EventForm.jsx, components/ExperienceForm.jsx,
 *           components/ui/ActionRow.jsx (the shared layout).
 */

import { Link } from "@/i18n/navigation";
import ActionRow from "@/components/ui/ActionRow";
import Button, { buttonLook } from "@/components/ui/Button";

/**
 * Cancel is a button when `onCancel` is given (the admin panel), else a link.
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
    <ActionRow className="mt-4">
      <Button type="submit" disabled={disabled} variant="primary" size="lg">
        {submitLabel}
      </Button>
      {onCancel ? (
        <Button type="button" variant="outlined" size="lg" onClick={onCancel}>
          {cancelLabel}
        </Button>
      ) : (
        <Link href={cancelHref} className={buttonLook("outlined", "lg")}>
          {cancelLabel}
        </Link>
      )}
    </ActionRow>
  );
}
