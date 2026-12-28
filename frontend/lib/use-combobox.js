// @ts-check
"use client";
/**
 * Module:   use-combobox
 * Purpose:  The keyboard and screen-reader half of a field with a suggestion
 *           list (W3C APG «Editable Combobox With List Autocomplete»), in one
 *           place: which row the arrows are on, what the field tells a screen
 *           reader, and keeping that row in view.
 * Touches:  scrolls the row an arrow key reached into view.
 * Does NOT: fetch, filter, draw, or decide what Enter does. The field keeps
 *           its own open and active state, because each one resets them at
 *           different moments.
 * Related:  components/{CitySearch,CitiesAutocomplete,AddressSearch,HeroSearch}.jsx,
 *           hooks/useTabsKeyboard.js · scripts/checks/one-owner-per-job.json
 *           (job `combobox`)
 * History:  MEH-4467 (creation: four hand-made copies; one of them never told a
 *           screen reader which suggestion the arrows were on).
 */
import { useEffect, useRef } from "react";

/**
 * @param {{
 *   listId: string,
 *   optionId: (index: number) => string,
 *   open: boolean,
 *   count: number,
 *   active: number,
 *   setActive: (next: number | ((current: number) => number)) => void,
 *   canRest?: boolean,
 *   onOpen?: () => void,
 *   expanded?: boolean,
 * }} options `active` -1 means no row. `canRest`: ArrowUp from the first row
 *   goes back to the typed text; without it, it stays on the first row.
 *   `onOpen`: ArrowDown on a closed list that has rows opens it. `expanded`: for a panel
 *   that also opens with no row in it (loading, nothing found).
 */
export function useCombobox({ listId, optionId, open, count, active, setActive, canRest = false, onOpen, expanded }) {
  const listOpen = open && count > 0;
  // Rows can shrink under the highlight, and an id that isn't there is worse than none.
  const current = listOpen && active >= 0 ? Math.min(active, count - 1) : -1;
  const currentId = current >= 0 ? optionId(current) : undefined;

  // Only a key press scrolls: a hover moving the list under the pointer would
  // pick the next row by itself.
  const movedByKey = useRef(false);
  useEffect(() => {
    if (!movedByKey.current || !currentId) return;
    movedByKey.current = false;
    document.getElementById(currentId)?.scrollIntoView?.({ block: "nearest" });
  }, [currentId]);

  /**
   * @param {import("react").KeyboardEvent} e
   * @returns {boolean} true when this was an arrow key and it is handled
   */
  const handleArrow = (e) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return false;
    if (!listOpen) {
      if (e.key !== "ArrowDown" || !onOpen || count === 0) return false;
      e.preventDefault();
      movedByKey.current = true;
      setActive(0);
      onOpen();
      return true;
    }
    e.preventDefault();
    movedByKey.current = true;
    if (e.key === "ArrowDown") setActive((i) => Math.min(i + 1, count - 1));
    else if (canRest) setActive((i) => Math.max(i - 1, -1));
    else setActive((i) => (i < 0 ? count - 1 : Math.max(i - 1, 0)));
    return true;
  };

  return {
    listOpen,
    handleArrow,
    inputProps: {
      role: "combobox",
      autoComplete: "off",
      "aria-expanded": expanded ?? listOpen,
      "aria-autocomplete": /** @type {const} */ ("list"),
      "aria-controls": listId,
      "aria-activedescendant": currentId,
    },
    /** @param {number} index */
    optionProps: (index) => ({
      id: optionId(index),
      onMouseEnter: () => {
        // A key press that moved nothing (already at the end) must not scroll now.
        movedByKey.current = false;
        setActive(index);
      },
    }),
  };
}
