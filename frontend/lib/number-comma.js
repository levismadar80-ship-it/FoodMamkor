// @ts-check
/**
 * Module:   number-comma
 * Purpose:  A comma in a number field means what the person meant. Chromium
 *           and Safari drop it without a word, so «12,50» was saved as 1250.
 * Does:     types a point instead of the comma; when three digits follow it
 *           («1,250», «1,234,567») it was a thousands separator and is taken
 *           out. A pasted number is read by the same two rules. In a field of
 *           step="any" (a map point) a comma is always a point. A field the browser cannot
 *           read («12-5») holds the form back: its value is "" there, and an
 *           empty price is saved as «no price».
 * Does NOT: check the value (min, max, step and the form's own rules do), or
 *           touch a field that is not type="number".
 * Why here: the field stays type="number", so the browser's checks, the
 *           spinbutton role and every form's own reading of it are unchanged.
 *           `execCommand` is the only call that types at the caret of a number
 *           field (it has no selectionStart); where it is missing the browser
 *           does what it did before.
 * Related:  components/ui/Input.jsx and Button.jsx (the callers) · e2e/flows (a real browser)
 * History:  MEH-4467 (creation, 26/12/2026; Safari 30/12/2026)
 */

const DECIMAL = /^\d+,\d*$/;
/** What «1,250» looks like after its comma was typed as a point. «0,250» is a quarter. */
const TYPED_THOUSANDS = /^[1-9]\d{0,2}\.\d{3}$/;
/** The next group, once a first one was read: «1,234,567» stands as «1234.567». */
const NEXT_THOUSANDS = /^\d{4,}\.\d{3}$/;

/** «1,250», «12,345.50»: every group after the first has three digits. @param {string} text */
function hasThousands(text) {
  const [whole, fraction = "0", ...more] = text.split(".");
  const [first, ...groups] = whole.split(",");
  return (
    more.length === 0 && groups.length > 0 && /^\d+$/.test(fraction) &&
    /^[1-9]\d{0,2}$/.test(first) && groups.every((group) => /^\d{3}$/.test(group))
  );
}

/**
 * A pasted number with its commas read, or null when it is not one.
 * @param {string} text
 * @param {boolean} [onlyPoints] a comma here is never a thousands separator
 */
export function readCommas(text, onlyPoints = false) {
  const clean = text.trim();
  if (!onlyPoints && hasThousands(clean)) return clean.replaceAll(",", "");
  return DECIMAL.test(clean) ? clean.replace(",", ".") : null;
}

/** @param {string} text */
const typeText = (text) => document.execCommand?.("insertText", false, text) ?? false;

/**
 * @param {Element | null | undefined} part
 * @returns {boolean} true when a number in `part` cannot be read; the browser
 *   then shows its message on it
 */
export function unreadNumberIn(part) {
  const fields = /** @type {NodeListOf<HTMLInputElement>} */ (part?.querySelectorAll('input[type="number"]') ?? []);
  const unread = Array.from(fields).find((f) => f.validity.badInput);
  unread?.reportValidity();
  return Boolean(unread);
}

/**
 * The same hold for a card that saves with a plain button and no form. Looks
 * in the nearest part of the page around the button that has a field.
 * @param {Element} button
 * @returns {boolean} true when the browser is showing its message instead
 */
export function heldByUnreadNumber(button) {
  let part = button.parentElement;
  while (part && !part.querySelector("input, select, textarea")) part = part.parentElement;
  return unreadNumberIn(part);
}

/**
 * @param {HTMLInputElement} field
 * @returns {() => void} stops listening
 */
export function listenForCommas(field) {
  let typedComma = false;
  let hadThousands = false;

  const read = (/** @type {Event} */ e, /** @type {string} */ text) => {
    if (!text.includes(",")) return;
    const wanted = text === "," ? "." : readCommas(text, field.step === "any");
    // «1234.» has the value "" until its next digit, which reads as emptied.
    const had = hadThousands;
    // The inserted text has no comma, so `before` lets it through.
    if (wanted === null || !typeText(wanted)) return;
    e.preventDefault();
    if (text !== ",") return;
    typedComma = true;
    hadThousands = had;
  };

  const before = (/** @type {InputEvent} */ e) => {
    const text = e.data ?? e.dataTransfer?.getData("text/plain") ?? "";
    // A real point after a comma: the number was typed over, and it means itself.
    if (text.includes(".")) typedComma = false;
    read(e, text);
  };
  // Safari has already dropped the comma when `beforeinput` comes (its data is
  // ""), so the key and the paste are read before it. Phones whose keyboard
  // names no key still go through `beforeinput`.
  const key = (/** @type {KeyboardEvent} */ e) => {
    if (e.key === "," && !e.ctrlKey && !e.metaKey && !e.altKey) read(e, ",");
  };
  const paste = (/** @type {ClipboardEvent} */ e) => read(e, e.clipboardData?.getData("text/plain") ?? "");

  const after = () => {
    if (field.value === "") {
      typedComma = false;
      hadThousands = false;
    }
    const group = TYPED_THOUSANDS.test(field.value) || (hadThousands && NEXT_THOUSANDS.test(field.value));
    if (!typedComma || !group || field.step === "any") return;
    typedComma = false;
    hadThousands = true;
    const whole = field.value.replace(".", "");
    field.select();
    typeText(whole);
  };

  // Most forms here are noValidate, so the browser itself does not stop them.
  // On the form, before React hears the submit at the root.
  const form = field.form;
  const hold = (/** @type {SubmitEvent} */ e) => {
    if (!field.validity.badInput) return;
    e.preventDefault();
    e.stopPropagation();
    field.reportValidity();
  };

  form?.addEventListener("submit", hold);
  field.addEventListener("keydown", key);
  field.addEventListener("paste", paste);
  field.addEventListener("beforeinput", before);
  field.addEventListener("input", after);
  return () => {
    form?.removeEventListener("submit", hold);
    field.removeEventListener("keydown", key);
    field.removeEventListener("paste", paste);
    field.removeEventListener("beforeinput", before);
    field.removeEventListener("input", after);
  };
}

/**
 * Gives the field to the caller's own ref too, whichever kind it is.
 * @param {import("react").ForwardedRef<HTMLInputElement>} ref
 * @param {HTMLInputElement} node
 * @returns {() => void} lets go of it
 */
export function handTo(ref, node) {
  if (typeof ref !== "function") {
    if (ref) ref.current = node;
    return () => {
      if (ref) ref.current = null;
    };
  }
  const release = /** @type {unknown} */ (ref(node));
  return typeof release === "function" ? () => release() : () => ref(null);
}
