// @ts-check
"use client";

/**
 * Module:   useMissingFields
 * Purpose:  A form's button stays pressable when something is missing, and the
 *           press says what: the first field with a problem gets the focus, and
 *           every such field shows its own line. A grey button gives no reason
 *           (GOV.UK Design System «Button», disabled buttons).
 * Does NOT: replace a button that is grey because there is nothing to save, a
 *           limit was reached, or a wait is running. Validate on the server.
 * Related:  __tests__/ButtonSaysWhatIsMissing.test.jsx, docs/DESIGN.md
 *           «A form's button says what is missing», messages `forms.missing`.
 *
 * @example
 * const missing = useMissingFields([
 *   { id: "report-text", problem: !text.trim() && t("report") },
 * ]);
 * const submit = () => { if (missing.stop()) return; … };
 * <Textarea id="report-text" error={missing.of("report-text")} … />
 */

import { useState } from "react";
import { flushSync } from "react-dom";

/** @param {{ id: string, problem: string | false | null | undefined }[]} fields in the order they are on the screen
 *  @param {{ open?: boolean }} [options] open: false while the dialog that holds the form is closed, so it reopens quiet */
export function useMissingFields(fields, { open = true } = {}) {
  const [asked, setAsked] = useState(false);
  const first = fields.find((f) => f.problem);
  // Everything is filled: the next empty form (after a send) starts quiet.
  if (asked && (!first || !open)) setAsked(false);
  return {
    /** The line to show under this field, only after a press. @param {string} id */
    of: (id) => (asked && fields.find((f) => f.id === id)?.problem) || undefined,
    /** Call first in the submit: true means something is missing, and it is now on screen. */
    stop: () => {
      if (!first) return false;
      // The line is on the page before the focus moves, so a screen reader
      // reads it as the field's description.
      flushSync(() => setAsked(true));
      document.getElementById(first.id)?.focus();
      return true;
    },
  };
}
