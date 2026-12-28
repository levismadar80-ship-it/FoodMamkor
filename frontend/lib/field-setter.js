// @ts-check
/**
 * Module:   field-setter
 * Purpose:  The onChange of a form held in one object: writes the field, and
 *           clears that field's error, so a field being fixed stops shouting
 *           (GOV.UK).
 * Does NOT: validate, or hold the form's state.
 * Related:  components/EventForm.jsx, ExperienceForm.jsx, RegistrationCta.jsx,
 *           ProductsSection.jsx.
 * History:  MEH-4467 (one copy of four).
 */

/** @param {(update: (errs: any) => any) => void} setErrors @param {string} field */
export function clearFieldError(setErrors, field) {
  setErrors((errs) => (errs[field] ? { ...errs, [field]: undefined } : errs));
}

/**
 * @param {(update: (form: any) => any) => void} setForm
 * @param {(update: (errs: any) => any) => void} setErrors
 * @returns {(field: string) => (e: { target: any }) => void}
 */
export function fieldSetter(setForm, setErrors) {
  return (field) => (e) => {
    const { type, checked, value } = e.target;
    setForm((form) => ({ ...form, [field]: type === "checkbox" ? checked : value }));
    clearFieldError(setErrors, field);
  };
}
