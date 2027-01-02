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
 *           text, and waits at the end. While the phone's keyboard is open the
 *           row waits at the end too: Safari's bar would cover half of it.
 * Does NOT: submit or navigate by itself — the form and the caller do.
 * Related:  components/EventForm.jsx, components/ExperienceForm.jsx,
 *           components/RecipeForm.jsx, components/admin/ProducerForm.jsx.
 */

import { useEffect, useRef, useState } from "react";
import { Link } from "@/i18n/navigation";
import Button, { buttonLook } from "@/components/ui/Button";
import { useKeyboardOpen } from "@/lib/use-visual-viewport-box";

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
  const typing = useKeyboardOpen(changed);
  const floats = changed && below && !typing;
  const cancelClass = floats ? "hidden" : "";
  return (
    <>
    <div
      data-testid="submit-row"
      data-bottom-bar={floats ? "" : undefined}
      className={[
        changed ? "py-3 bg-background" : "pt-4",
        changed && !typing && "sticky bottom-[var(--cookie-banner-h,0px)] z-20",
        floats && "border-t border-border pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]",
      ].filter(Boolean).join(" ")}
    >
    {/* Phone: two equal buttons; when the words of one need more than half
        (English, large text) the row gives it more or a line of its own, and
        no word drops to a second line inside a button (MEH-4821). */}
    <div className="grid grid-flow-col auto-cols-fr gap-3 max-sm:flex max-sm:flex-wrap max-sm:[&>*]:min-w-max max-sm:[&>*]:flex-1 sm:w-fit">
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

// All that is above the bottom edge is one zone. An observer reports crossings
// alone: from past the form's end, a jump up to a field with an error went from
// «not seen» to «not seen», and the row kept the look of the form's end.
const UP_TO_THE_BOTTOM_EDGE = { rootMargin: "1000000px 0px 0px 0px" };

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
    }, UP_TO_THE_BOTTOM_EDGE);
    io.observe(ref.current);
    return () => io.disconnect();
  }, []);
  return [ref, below];
}
