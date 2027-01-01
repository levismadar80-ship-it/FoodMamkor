// @ts-check
"use client";

/**
 * Module:   useProductErrors
 * Purpose:  MEH-4467 — the one error line of the products card, and where it
 *           is written: beside what failed. Above the list it moved an owner
 *           with many products a long way from the photo or the button she
 *           pressed.
 * Does NOT: hold the fields' own errors, or choose the words (both stay in
 *           components/ProductsSection.jsx).
 * Related:  components/ProductsSection.jsx, components/ui/InlineMessage.jsx.
 * History:  MEH-4467 (creation, inside ProductsSection; then a file of its own).
 */

import { useState } from "react";

import InlineMessage from "@/components/ui/InlineMessage";
import revealOnMount from "@/lib/reveal-on-mount";
import { showToast } from "@/lib/toast";
import { useLatestRef } from "@/lib/use-latest-ref";

/** @param {{ adding: boolean, editingId: unknown }} open the forms open now */
export default function useProductErrors({ adding, editingId }) {
  const [error, setError] = useState("");
  const [errorAt, setErrorAt] = useState("list");
  const openForms = useLatestRef({ new: adding, edit: editingId });
  const fail = (/** @type {string} */ at, /** @type {string} */ text) => {
    setErrorAt(at);
    setError(text);
  };
  return {
    fail,
    // She closed the form, or opened another product's, before the answer came: a toast.
    failSave: (/** @type {"new" | "edit"} */ at, /** @type {unknown} */ form, /** @type {string} */ text) =>
      openForms.current[at] === form ? fail(at, text) : showToast.error(text),
    clearError: () => setError(""),
    /** What the edit form or the list was told is over; the add form keeps its own. */
    clearEditError: () => {
      if (!errorAt.startsWith("new")) setError("");
    },
    errorLine: (/** @type {string} */ at, className = "") =>
      error && errorAt === at && <InlineMessage ref={revealOnMount} className={className}>{error}</InlineMessage>,
  };
}
