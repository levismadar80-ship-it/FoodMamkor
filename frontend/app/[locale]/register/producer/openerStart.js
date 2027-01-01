// @ts-check
/**
 * Module:   openerStart
 * Purpose:  Which screen /register/producer opens on: the list of ways to
 *           sign up (ImportOpener), or the form itself.
 * Does NOT: move between the screens (lib/use-history-step.js, key `way`).
 * Related:  ./RegisterProducerClient.jsx · ./steps/ImportOpener.jsx
 * History:  MEH-4590 (Sapir 31/12/2026: one opening screen for every way).
 */

/**
 * The form without the list first: for the sign-in link on the form, which
 * brings her back to where she was. A tap on «אמלא בעצמי» leaves the
 * same `way=form` in the address, so a reload right then stays on the form
 * too. The history hook drops it once read; a later reload shows the list,
 * with the saved fill offered on it.
 */
export const FORM_PATH = "/register/producer?way=form";

/**
 * An organizer has one way only, and a prefill link already filled the form.
 * @param {{ get: (key: string) => string | null }} params
 * @param {string} kind
 * @returns {import("./steps/ImportOpener").ImportScreen}
 */
export function firstScreen(params, kind) {
  if (kind === "organizer" || params.get("prefill") || params.get("way") === "form") return "form";
  return "choose";
}
