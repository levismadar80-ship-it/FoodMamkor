// @ts-check
/**
 * Module:   number-shape
 * Purpose:  Two one-line questions about a number that several files asked with
 *           their own copy.
 * Used by:  components/EventForm.jsx, components/ExperienceForm.jsx,
 *           lib/hours.js, lib/header-status.js.
 * History:  MEH-4467 (creation).
 */

/** Whether what was typed is a whole number. @param {unknown} value */
export const isWholeNumber = (value) => Number.isInteger(Number(value));

/** 9 as "09": the padded part of a stored "HH:MM". @param {number} n */
export const pad2 = (n) => String(n).padStart(2, "0");
