// @ts-check
/**
 * Failure-key → translation lookup for the MEH-306 password policy.
 *
 * Pure, locale-agnostic helpers. Callers pass a translator function `t`
 * scoped to the `auth.passwordValidation` namespace (e.g. from
 * `useTranslations("auth.passwordValidation")`); strings live in
 * `frontend/messages/{he,en}.json` so /en users see English copy on
 * 422 validation failures.
 *
 * The known keys are the backend's `PolicyFailure` literals
 * (backend/app/services/password_policy.py), read from the generated
 * server-constants.json. A key outside that list falls back to the
 * `fallback` message; __tests__/ServerCodesHaveCopy.test.js fails when a
 * server code has no message, so a new code never reaches t() without one.
 *
 * MEH-628: lib was previously hardcoded Hebrew. Migrated to `t()`
 * injection so the lib stays pure and locale-agnostic.
 */

import { PASSWORD_MIN_LENGTH } from "./validators";
import SHARED from "@/lib/server-constants.json";

// The failure codes the server can answer (PolicyFailure in
// services/password_policy.py, via the generated server-constants.json).
const KNOWN_KEYS = SHARED.password_failure_codes;

function requireTranslator(t) {
  if (typeof t !== "function") {
    throw new Error(
      "passwordMessages: caller must pass a translator function `t` scoped to auth.passwordValidation",
    );
  }
}

/**
 * Map a failure key to its translated message. Unknown keys → fallback.
 * `too_short` is rendered with the PASSWORD_MIN_LENGTH ICU param so
 * callers don't need to know the policy minimum.
 */
export function failureMessage(key, t) {
  requireTranslator(t);
  if (key === "too_short") {
    return t("too_short", { min: PASSWORD_MIN_LENGTH });
  }
  if (KNOWN_KEYS.includes(key)) {
    return t(key);
  }
  return t("fallback");
}

/**
 * Map a backend 422 detail.failures array to the FIRST renderable
 * message. Used by /reset-password, /register, and /settings catch
 * blocks to surface the most-relevant failure when multiple fire.
 */
export function firstFailureMessage(failures, t) {
  requireTranslator(t);
  if (!Array.isArray(failures) || failures.length === 0) {
    return t("fallback");
  }
  return failureMessage(failures[0], t);
}
