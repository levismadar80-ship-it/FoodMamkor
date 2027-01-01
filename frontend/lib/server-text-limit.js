// @ts-check

/** @typedef {HTMLInputElement | HTMLTextAreaElement} TextField */

/**
 * Pydantic and PostgreSQL count Unicode code points. HTML maxlength counts
 * UTF-16 units and can reject an emoji before React even sees the input.
 * Apply only to free text, leaving codes and other native constraints alone.
 * @param {number} max
 */
export function serverTextLimit(max) {
  // A missing limit (a schema key that moved) must not turn every keystroke
  // into a delete: leave the field alone and let the server answer.
  if (!Number.isInteger(max) || max <= 0) return {};
  /** Code points in the field before the edit that is now landing. */
  /** @type {WeakMap<TextField, number>} */
  const before = new WeakMap();
  /** @param {string} text */
  const count = (text) => Array.from(text).length;

  /**
   * @param {TextField} field
   * @param {string | null | undefined} inserted the event's own text, if any
   */
  function trimInsertion(field, inserted) {
    const { value, selectionEnd } = field;
    const total = count(value);
    // Unknown start (no focus seen, e.g. a scripted value): count the
    // event's own text as the insertion, or cap the whole value.
    const previous = before.has(field)
      ? /** @type {number} */ (before.get(field))
      : inserted
        ? total - count(inserted)
        : 0;
    before.set(field, total);
    if (value.length <= max || selectionEnd === null) return false;
    // Trim only what this edit added: text that was already there (a value
    // longer than the cap, filled by the server or an AI reader) stays.
    const excess = Math.min(total - max, total - previous);
    if (excess <= 0) return false;
    // DOM offsets are UTF-16 indices, so convert only after slicing by code
    // point. selectionEnd, not selectionStart: a drop leaves the dropped text
    // selected, and the cut belongs to the end of what was inserted.
    const prefix = Array.from(value.slice(0, selectionEnd));
    const start = prefix.slice(0, -excess).join("").length;
    field.setRangeText("", start, selectionEnd, "end");
    before.set(field, count(field.value));
    return true;
  }

  return {
    // Read by ui/Textarea, which shows the count near the limit.
    "data-text-max": max,
    /** @param {import("react").FocusEvent<TextField>} event */
    onFocusCapture(event) {
      before.set(event.currentTarget, count(event.currentTarget.value));
    },
    /** @param {import("react").SyntheticEvent<TextField>} event */
    onInputCapture(event) {
      const input = /** @type {InputEvent} */ (event.nativeEvent);
      if (input.isComposing) return;
      if (input.inputType?.startsWith("delete")) {
        before.set(event.currentTarget, count(event.currentTarget.value));
        return;
      }
      trimInsertion(event.currentTarget, input.data);
    },
    /** @param {import("react").CompositionEvent<TextField>} event */
    onCompositionEnd(event) {
      const field = event.currentTarget;
      if (trimInsertion(field, event.data)) {
        field.dispatchEvent(new Event("input", { bubbles: true }));
      }
    },
  };
}
