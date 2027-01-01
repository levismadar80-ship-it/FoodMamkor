// @ts-check
/**
 * Module:   useExtensionPrefill
 * Purpose:  Puts the «הוסף למהמקור» extension's values on the admin form
 *           once: the create form, which saves a draft unless told otherwise (MEH-4049), or an existing
 *           draft's edit form (MEH-4141). Moved out of ProducerForm.jsx.
 * Does NOT: decide which fields an existing draft takes (lib/extension-import.js
 *           toDraftFill sends only its empty ones); save anything.
 */
import { useEffect, useRef } from "react";

/**
 * The values land once — a later render must not put them back over the
 * admin's edits. She still reviews and presses the save button.
 * @param {Record<string, any> | null} prefill
 * @param {(fn: (f: any) => any) => void} setForm
 * @param {(() => void) | null} [onApplied]  MEH-4141: told once the values are on the form
 */
export default function useExtensionPrefill(prefill, setForm, onApplied = null) {
  const appliedRef = useRef(false);
  useEffect(() => {
    if (!prefill || appliedRef.current) return;
    appliedRef.current = true;
    setForm((f) => ({ ...f, ...prefill }));
    onApplied?.();
  }, [prefill, setForm, onApplied]);
}
