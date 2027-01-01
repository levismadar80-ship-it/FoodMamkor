// @ts-check
/**
 * Module:   ButtonSpinner
 * Purpose:  The loading sign inside a button while its action runs.
 * Does NOT: disable the button or keep its label (the caller does).
 * Related:  components/ui/Button.jsx, components/ui/Pressable.jsx,
 *           components/ui/window-chunk.jsx.
 * History:  Moved from components/ to ui/ (MEH-4467): ui/ parts used it, and a
 *           ui/ part imports no feature component (import-direction.sh).
 */
import { SEED_PATH, SEED_ROTATIONS } from "@/lib/brand-seeds";

/**
 * ButtonSpinner — the project's standard in-button loading indicator.
 *
 * Used inside `<button>` elements to replace the static label while an
 * async submit / action is in flight. Pattern:
 *
 *   <button disabled={loading} type="submit" className="...">
 *     {loading ? (
 *       <span className="inline-flex items-center gap-2">
 *         <ButtonSpinner />
 *         בשליחה…
 *       </span>
 *     ) : (
 *       "שלחו"
 *     )}
 *   </button>
 *
 * Consumers should:
 *   - Keep `disabled={loading}` on the button so the user can't submit twice
 *   - Pick a contextually-appropriate gerund-noun ("בשליחה", "בהרשמה",
 *     "בהתחברות", etc.) — ADR-014: UI loading/error = plural/gerund, not feminine
 *   - Reset loading state in `finally` / on error so the button recovers
 *
 * It is the logo's five seeds in the button's own colour, lighting up one after
 * the other like BrandLoader (Sapir 23/12/2026; a ring until then). They do not
 * turn. The logo's colours are not used here: on the green and the red button
 * some of them all but disappear. Under reduced motion all five are lit.
 *
 * Size defaults to 20px, for text of 14-16px. Override with `size` if needed.
 *
 * Form submit loading state.
 */
export default function ButtonSpinner({ size = 20, className = "" }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="-48 -48 96 96"
      fill="currentColor"
      className={`button-spinner ${className}`}
      aria-hidden="true"
      focusable="false"
    >
      {SEED_ROTATIONS.map((deg, i) => (
        <path key={deg} transform={`rotate(${deg})`} d={SEED_PATH} style={{ animationDelay: `${(i - 5) * 0.22}s` }} />
      ))}
    </svg>
  );
}
