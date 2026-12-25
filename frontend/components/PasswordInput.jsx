// @ts-check
"use client";

/**
 * MEH-306 — reusable password input with live policy feedback.
 *
 * Composes:
 *   - <input type="password" | "text"> with eye toggle (Israeli banking
 *     convention: eye at the visual end of the LTR input field).
 *   - Synchronous length check (PASSWORD_MIN_LENGTH from validators).
 *   - Async breach check via POST /auth/check-password (rate-limited
 *     30/min/IP server-side; debounced 500ms client-side; AbortController
 *     cancels stale requests).
 *
 * Rendering layers (intentional split):
 *   1. *Inline checklist below the input* — sync length, async breach,
 *      and (when `showCurrentPasswordReuse`) a pending tile noting that
 *      reuse is verified server-side at submit. This is the live-typing
 *      coach.
 *   2. *Form-level error div* — owned by the parent page (/signup,
 *      /reset-password, /settings). Surfaces 422 failures from the
 *      submit handler (`too_short`, `too_common`, `same_as_current`)
 *      via passwordMessages.firstFailureMessage. PasswordInput does
 *      NOT render reuse-failure tiles itself because it cannot know
 *      the user's current_hash; the server has the only authority on
 *      that, and it ships the failure on the actual submit response.
 *
 * Failures the input renders inline (preview):
 *   - "✓ N תווים" / "○ N תווים"     — sync; reflects the immediate value
 *   - "✓ לא דלפה ברשת" / "○ לא דלפה ברשת" / "בבדיקה…" — async / pending
 *   - "○ שונה מהקודמת — נבדק בשרת"   — informational only (when prop set)
 *
 * Failures the parent page renders (post-submit):
 *   - All three Hebrew strings via passwordMessages, on the form-level
 *     error div, on 422 from /auth/{register,reset-password} or
 *     PATCH /users/me/password.
 *
 * Fail-soft on /auth/check-password errors (network, 429, 5xx) — leaves
 * the last known apiFailures in place; backend re-validates on submit
 * regardless. Avoids blocking submit on a transient client-side check.
 */

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Eye, EyeSlash, Check, Circle } from "@phosphor-icons/react";

import api from "@/lib/api";
import { failureMessage } from "@/lib/password-messages";
import { PASSWORD_MIN_LENGTH } from "@/lib/validators";
import ButtonSpinner from "@/components/ButtonSpinner";
import Pressable from "@/components/ui/Pressable";

const HIBP_DEBOUNCE_MS = 500;

/** @param {boolean} invalid */
const borderOf = (invalid) => (invalid ? "border-error" : "border-control");

/** @param {string} inputId @param {string} [error] */
const errorIdOf = (inputId, error) => (error ? `${inputId}-error` : undefined);

/** @param {{ id?: string, children?: import("react").ReactNode }} props */
function FieldError({ id, children }) {
  if (!children) return null;
  return <p id={id} className="mt-1.5 text-xs text-error">{children}</p>;
}

/** @param {{ name?: string, id?: string, value?: string, onChange?: (e: import("react").ChangeEvent<HTMLInputElement>) => void, showCurrentPasswordReuse?: boolean, placeholder?: string, ariaLabel?: string, required?: boolean, autoComplete?: string, onValidityChange?: (valid: boolean) => void, testId?: string, invalid?: boolean, error?: string }} props */
export default function PasswordInput({
  name = "password",
  id,
  value,
  onChange,
  showCurrentPasswordReuse = false,
  placeholder,
  ariaLabel,
  required = true,
  autoComplete = "new-password",
  onValidityChange,
  // MEH-215: opt-in E2E handle (docs/E2E-LOCATORS.md — testid + test land in
  // the same commit, never sprinkled). Undefined at the two call sites that
  // don't pass it, so React omits the attribute and their DOM is unchanged.
  testId,
  // A submit that failed on this field: red outline, and `error` under it.
  invalid = false,
  error,
}) {
  // MEH-628: scoped translator for password-policy failure copy.
  const tValidation = useTranslations("auth.passwordValidation");
  const tForm = useTranslations("forms.password");
  const placeholderText = placeholder ?? tForm("placeholder_default");
  const ariaLabelText = ariaLabel ?? tForm("aria_label_default");
  const [show, setShow] = useState(false);
  const [apiFailures, setApiFailures] = useState([]);
  // The last value whose check answered (or failed). «Checking» is derived:
  // a long-enough value that has no answer yet — no flag set inside the
  // effect (react-hooks/set-state-in-effect).
  const [checkedValue, setCheckedValue] = useState(/** @type {string|null} */ (null));
  const abortRef = useRef(null);

  const inputId = id || `pw-${name}`;
  const tooShort = (value || "").length < PASSWORD_MIN_LENGTH;
  const isChecking = !tooShort && checkedValue !== value;

  // Debounced /auth/check-password. Fires only when the candidate is
  // long enough to potentially pass schema validation server-side
  // (Pydantic strips + rejects below PASSWORD_MIN_LENGTH with 422
  // anyway). Skipping the call for short values saves a round-trip
  // and keeps us well under the 30/min/IP ceiling.
  // Below the length floor, drop any stale apiFailures so the checklist
  // resets cleanly. Done during render (not in the effect below), so the
  // short value never paints with the old list (react-hooks/set-state-in-effect).
  if (tooShort && apiFailures.length > 0) setApiFailures([]);
  // A value retyped after going short is checked again, not shown as answered.
  if (tooShort && checkedValue !== null) setCheckedValue(null);

  useEffect(() => {
    if (tooShort) {
      if (abortRef.current) abortRef.current.abort();
      return;
    }

    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const handle = setTimeout(async () => {
      try {
        const res = await api.post(
          "/auth/check-password",
          { candidate: value },
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        const failures = Array.isArray(res?.data?.failures)
          ? res.data.failures
          : [];
        setApiFailures(failures);
      } catch (err) {
        // Fail-soft: 429 / 5xx / network → reset to "no known failure"
        // so the next keystroke retries cleanly. Backend re-validates
        // on the actual submit; the user doesn't get blocked from
        // progressing on a transient error.
        if (controller.signal.aborted) return;
        setApiFailures([]);
      } finally {
        if (!controller.signal.aborted) setCheckedValue(value);
      }
    }, HIBP_DEBOUNCE_MS);

    return () => {
      clearTimeout(handle);
      controller.abort();
    };
  }, [value, tooShort]);

  // Bubble overall validity to the parent (used to gate submit buttons).
  // "valid" means: length OK + no async failures known. We deliberately
  // allow submit while `isChecking` so the UX doesn't deadlock on slow
  // networks — backend is the authority on submit anyway.
  useEffect(() => {
    if (typeof onValidityChange !== "function") return;
    onValidityChange(!tooShort && apiFailures.length === 0);
  }, [tooShort, apiFailures, onValidityChange]);

  const breachOk =
    !tooShort && !isChecking && !apiFailures.includes("too_common");
  const breachPending = !tooShort && isChecking;

  return (
    <div>
      <div className="relative">
        <input
          id={inputId}
          data-testid={testId}
          name={name}
          type={show ? "text" : "password"}
          value={value}
          onChange={onChange}
          placeholder={placeholderText}
          aria-label={ariaLabelText}
          required={required}
          autoComplete={autoComplete}
          aria-invalid={invalid || undefined}
          aria-describedby={errorIdOf(inputId, error)}
          dir="ltr"
          className={`w-full min-h-touch border ${borderOf(invalid)} rounded-sm bg-surface-card text-text pr-12 pl-3 py-2.5 text-left rtl:text-right outline-none focus-visible:ring-2 focus-visible:ring-primary transition`} // rtl-ok: pr-12 reserves the dir="ltr" eye toggle (MEH-2554 — pr-11 let the 44px toggle sit on the text)
        />
        <Pressable
          type="button"
          data-testid={testId ? `${testId}-toggle` : undefined}
          onClick={() => setShow((v) => !v)}
          className="absolute right-0.5 top-1/2 -translate-y-1/2 text-fg-muted hover:text-text transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-full p-3" // rtl-ok: eye toggle inside the dir="ltr" input
          aria-label={show ? tForm("toggle_hide") : tForm("toggle_show")}
          aria-pressed={show}
          tabIndex={0}
        >
          {show ? (
            <EyeSlash size={20} weight="regular" aria-hidden="true" />
          ) : (
            <Eye size={20} weight="regular" aria-hidden="true" />
          )}
        </Pressable>
      </div>

      <FieldError id={errorIdOf(inputId, error)}>{error}</FieldError>

      {/* Checklist — only render once the user starts typing so the form
          doesn't show "failing" tiles before any input. aria-live keeps
          screen readers in the loop without spamming on every keystroke. */}
      {(value || "").length > 0 && (
        <ul className="mt-2 space-y-1" aria-live="polite">
          <li
            className={`text-xs flex items-center gap-1.5 ${
              tooShort ? "text-fg-muted" : "text-primary"
            }`}
          >
            {tooShort ? (
              <Circle size={14} aria-hidden="true" />
            ) : (
              <Check size={14} weight="bold" aria-hidden="true" />
            )}
            {tooShort
              ? failureMessage("too_short", tValidation)
              : tForm("min_length", { min: PASSWORD_MIN_LENGTH })}
          </li>
          <li
            className={`text-xs flex items-center gap-1.5 ${
              breachOk
                ? "text-primary"
                : breachPending
                  ? "text-fg-muted"
                  : "text-error"
            }`}
          >
            {breachOk ? (
              <Check size={14} weight="bold" aria-hidden="true" />
            ) : breachPending ? (
              <ButtonSpinner size={16} />
            ) : (
              <Circle size={14} aria-hidden="true" />
            )}
            {breachPending
              ? tForm("checking")
              : apiFailures.includes("too_common")
                ? failureMessage("too_common", tValidation)
                : tForm("not_breached")}
          </li>
          {showCurrentPasswordReuse && (
            <li className="text-xs flex items-center gap-1.5 text-fg-muted">
              <Circle size={14} aria-hidden="true" />
              {tForm("different_from_current")}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
