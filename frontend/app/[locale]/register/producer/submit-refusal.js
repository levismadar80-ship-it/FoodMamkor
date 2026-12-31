// @ts-check
/**
 * Module:   submit-refusal
 * Purpose:  what a refused business sign-up says, and on which screen: the
 *           password's own reasons belong on the first step, all else under
 *           the send button.
 * Does NOT: move between steps or set state (RegisterProducerClient does).
 * History:  MEH-4467 (creation)
 */
import { formErrorMessage } from "@/lib/errors";
import { firstFailureMessage } from "@/lib/password-messages";

/**
 * @param {any} err  the axios error of the sign-up request
 * @param {{ isUpgrade: boolean, t: any, tPassword: any }} ctx
 *   `tPassword` is the translator of `auth.passwordValidation`.
 * @returns {{ atPassword: boolean, text: string }}
 */
export function submitRefusal(err, { isUpgrade, t, tPassword }) {
  const status = err?.response?.status;
  const detail = err?.response?.data?.detail;
  // MEH-328: only the upgrade path answers 409 (non-upgrade removed in Chunk B).
  if (status === 409 && isUpgrade) {
    return { atPassword: false, text: t("auth.register.producer.errors.already_has_producer") };
  }
  // MEH-4467: only the server knows a leaked or common password. «Try again»
  // under the send button sent her in circles.
  if (status === 422 && Array.isArray(detail?.failures)) {
    return { atPassword: true, text: firstFailureMessage(detail.failures, tPassword) };
  }
  // MEH-957: a 422 can carry an ARRAY of Pydantic errors; formErrorMessage()
  // collapses string/array shapes to one sentence. MEH-4467: a 429 carries no
  // sentence, and «connection error, try again» sent her back into the limit.
  const tError = (/** @type {string} */ key, /** @type {any} */ values) => t(`error.${key}`, values);
  return { atPassword: false, text: formErrorMessage(err, tError, t("auth.register.producer.errors.generic")) };
}
