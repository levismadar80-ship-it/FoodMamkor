// @ts-check

/** @typedef {HTMLInputElement | HTMLTextAreaElement} TextField */

/**
 * Pydantic and PostgreSQL count Unicode code points. HTML maxlength counts
 * UTF-16 units and can reject an emoji before React even sees the input.
 * Apply only to free text, leaving codes and other native constraints alone.
 * @param {number} max
 */
export function serverTextLimit(max) {
  /** @param {TextField} field */
  function trimInsertion(field) {
    const { value, selectionStart } = field;
    if (value.length <= max || selectionStart === null) return false;
    const excess = Array.from(value).length - max;
    if (excess <= 0) return false;
    // Keep the suffix when pasting into the middle of a value. DOM offsets
    // are UTF-16 indices, so convert only after slicing by code point.
    const prefix = Array.from(value.slice(0, selectionStart));
    const start = prefix.slice(0, -excess).join("").length;
    field.setRangeText("", start, selectionStart, "end");
    return true;
  }

  return {
    /** @param {import("react").SyntheticEvent<TextField>} event */
    onInputCapture(event) {
      const input = /** @type {InputEvent} */ (event.nativeEvent);
      if (input.isComposing || input.inputType?.startsWith("delete")) return;
      trimInsertion(event.currentTarget);
    },
    /** @param {import("react").CompositionEvent<TextField>} event */
    onCompositionEnd(event) {
      const field = event.currentTarget;
      if (trimInsertion(field)) {
        field.dispatchEvent(new Event("input", { bubbles: true }));
      }
    },
  };
}
