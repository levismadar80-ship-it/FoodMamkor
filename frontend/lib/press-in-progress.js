// @ts-check
/**
 * Module:   press-in-progress
 * Purpose:  Is a press going on (pointerdown seen, its click not yet)? Leaving
 *           a field by pressing a button blurs the field on the way down. What
 *           the blur does to the page must wait for that press, or the button
 *           moves from under it and the click is lost (MEH-4541, MEH-2944).
 * Does NOT: measure time. How long she holds the button makes no difference;
 *           only a press whose click never comes (a drag, a disabled button)
 *           ends by itself, NO_CLICK_MS after the button is let go.
 * Related:  components/CitiesAutocomplete.jsx, components/dashboard/edit/LocationsEditor.jsx
 * History:  MEH-4467 (moved out of CitiesAutocomplete, second user).
 */

let active = false;
/** She holds it down now. On touch the order is pointerdown, pointerup, blur, click: up is not yet the end. */
let held = false;
const ENDS = ["click", "pointercancel"];
if (typeof document !== "undefined") {
  document.addEventListener("pointerdown", () => { active = true; held = true; }, true);
  document.addEventListener("pointerup", () => { held = false; }, true);
  for (const name of ENDS) document.addEventListener(name, () => { active = false; held = false; }, true);
}

/** Once let go, its click comes within milliseconds or not at all. */
export const NO_CLICK_MS = 1500;

export const pressInProgress = () => active;

/**
 * Runs `run` now, or once the press going on has done its click.
 * @param {() => void} run
 * @returns {() => void} cancels it
 */
export function afterPress(run) {
  if (!active) {
    run();
    return () => {};
  }
  /** @type {ReturnType<typeof setTimeout>} */
  let timer;
  const unhear = () => {
    document.removeEventListener("pointerup", letGo, true);
    for (const name of ENDS) document.removeEventListener(name, ended, true);
  };
  const stop = () => {
    clearTimeout(timer);
    unhear();
  };
  // Heard before the button's own handler: 0 lets that one finish first.
  const ended = () => {
    stop();
    timer = setTimeout(run, 0);
  };
  const letGo = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      unhear();
      run();
    }, NO_CLICK_MS);
  };
  for (const name of ENDS) document.addEventListener(name, ended, true);
  if (held) document.addEventListener("pointerup", letGo, true);
  else letGo();
  return stop;
}
