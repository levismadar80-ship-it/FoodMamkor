// @ts-check
"use client";

/**
 * Module:   SubmitCancelRow
 * Purpose:  The submit + cancel pair at the end of the event, experience and
 *           recipe forms: side by side and one width, the whole row on a
 *           phone, so the three cannot drift apart again (MEH-4467).
 * Does NOT: submit or navigate by itself — the form and the caller do.
 * Related:  components/EventForm.jsx, components/ExperienceForm.jsx,
 *           components/RecipeForm.jsx.
 */

import { Link } from "@/i18n/navigation";
import Button, { buttonLook } from "@/components/ui/Button";

/**
 * Cancel is a button when `onCancel` is given, a link with `cancelHref`, else absent.
 * `beforeCancel` runs first in both, for a form that drops its kept text on cancel.
 * @param {{ submitLabel: string, disabled?: boolean, cancelLabel: string, onCancel?: () => void, cancelHref?: string, beforeCancel?: () => void }} props
 */
export default function SubmitCancelRow({
  submitLabel,
  disabled,
  cancelLabel,
  onCancel,
  cancelHref,
  beforeCancel,
}) {
  return (
    <div className="grid grid-flow-col auto-cols-fr gap-3 pt-4 sm:inline-grid">
      <Button type="submit" disabled={disabled} variant="primary" size="lg">
        {submitLabel}
      </Button>
      {onCancel ? (
        <Button type="button" variant="outlined" size="lg" onClick={() => { beforeCancel?.(); onCancel(); }}>
          {cancelLabel}
        </Button>
      ) : cancelHref ? (
        <Link href={cancelHref} onClick={beforeCancel} className={buttonLook("outlined", "lg")}>
          {cancelLabel}
        </Link>
      ) : null}
    </div>
  );
}
