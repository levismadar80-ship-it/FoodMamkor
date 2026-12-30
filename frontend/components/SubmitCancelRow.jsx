// @ts-check
"use client";

/**
 * Module:   SubmitCancelRow
 * Purpose:  The submit + cancel pair at the end of the event, experience and
 *           recipe forms: side by side and one width, the whole row on a
 *           phone, so the three cannot drift apart again (MEH-4467).
 *           In a long form that has unsaved text (`changed`) the row stays at
 *           the bottom of the screen until its own place is reached, so a small
 *           change is saved without a scroll to the end (29/12/2026; Shopify's
 *           save bar shows on the first change too). One row, not a second
 *           button. While it floats only the submit shows: «ביטול» drops the
 *           text, and waits at the end.
 * Does NOT: submit or navigate by itself — the form and the caller do.
 * Related:  components/EventForm.jsx, components/ExperienceForm.jsx,
 *           components/RecipeForm.jsx, components/admin/ProducerForm.jsx.
 */

import { useEffect, useRef, useState } from "react";
import { Link } from "@/i18n/navigation";
import Button, { buttonLook } from "@/components/ui/Button";

/**
 * Cancel is a button when `onCancel` is given, a link with `cancelHref`, else absent.
 * `beforeCancel` runs first in both, for a form that drops its kept text on cancel.
 * @param {{ submitLabel: string, disabled?: boolean, cancelLabel: string, onCancel?: () => void, cancelHref?: string, beforeCancel?: () => void, changed?: boolean }} props
 */
export default function SubmitCancelRow({
  submitLabel,
  disabled,
  cancelLabel,
  onCancel,
  cancelHref,
  beforeCancel,
  changed = false,
}) {
  const [end, below] = useIsBelow();
  const floats = changed && below;
  const cancelClass = floats ? "hidden" : "";
  return (
    <>
    <div
      data-testid="submit-row"
      data-bottom-bar={floats ? "" : undefined}
      className={changed
        ? `sticky bottom-[var(--cookie-banner-h,0px)] z-20 py-3 bg-background ${floats ? "border-t border-border pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]" : ""}`
        : "pt-4"}
    >
    <div className="grid grid-flow-col auto-cols-fr gap-3 sm:w-fit">
      <Button type="submit" disabled={disabled} variant="primary" size="lg">
        {submitLabel}
      </Button>
      {onCancel ? (
        <Button type="button" variant="outlined" size="lg" className={cancelClass} onClick={() => { beforeCancel?.(); onCancel(); }}>
          {cancelLabel}
        </Button>
      ) : cancelHref ? (
        <Link href={cancelHref} onClick={beforeCancel} className={`${buttonLook("outlined", "lg")} ${cancelClass}`}>
          {cancelLabel}
        </Link>
      ) : null}
    </div>
    </div>
    <span ref={end} aria-hidden="true" className="block h-px" />
    </>
  );
}

/** Whether a spot is still under the bottom of the screen; false where the browser cannot say.
 * @returns {[import("react").RefObject<HTMLSpanElement | null>, boolean]} */
function useIsBelow() {
  const ref = useRef(/** @type {HTMLSpanElement | null} */ (null));
  const [below, setBelow] = useState(false);
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === "undefined") return undefined;
    const io = new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1];
      setBelow(!entry.isIntersecting && entry.boundingClientRect.top > 0);
    });
    io.observe(ref.current);
    return () => io.disconnect();
  }, []);
  return [ref, below];
}
