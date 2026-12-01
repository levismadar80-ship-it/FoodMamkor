// @ts-check
/**
 * Module:   useExtensionPrefill
 * Purpose:  Puts the «הוסף למהמקור» extension's values on the admin create
 *           form once, as a draft (MEH-4049). Moved out of ProducerForm.jsx.
 */
import { useEffect, useRef } from "react";

/**
 * MEH-4049: the «הוסף למהמקור» extension's values land on the CREATE form
 * only, as a draft, and once — a later render must not put them back over the
 * admin's edits. She still reviews and presses «צור עסק».
 * @param {Record<string, any> | null} prefill
 * @param {any} producerId — set on the edit page, where nothing is applied
 * @param {(fn: (f: any) => any) => void} setForm
 * @param {(v: boolean) => void} setAsDraft
 */
export default function useExtensionPrefill(prefill, producerId, setForm, setAsDraft) {
  const appliedRef = useRef(false);
  useEffect(() => {
    if (!prefill || producerId || appliedRef.current) return;
    appliedRef.current = true;
    setForm((f) => ({ ...f, ...prefill }));
    setAsDraft(true);
  }, [prefill, producerId, setForm, setAsDraft]);
}
