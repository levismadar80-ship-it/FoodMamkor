// @ts-check

/**
 * Purpose: Locks page scroll under an open sheet, counted so that two layers can lock together.
 */
const axes = ["overflow", "overflow-x", "overflow-y"];
/** @type {WeakMap<HTMLElement, {count: number, original: [string, string, string][]}>} */
const locks = new WeakMap();

/**
 * Multiple independently mounted layers can lock the same scroll container.
 * Only the last release restores its original inline value, in any cleanup
 * order (including React Activity hiding a page and its portalled sheet).
 * @param {HTMLElement} element
 * @returns {() => void}
 */
export function acquireScrollLock(element) {
  let lock = locks.get(element);
  if (!lock) {
    const { style } = element;
    const names = style.getPropertyValue("overflow") ? axes.slice(0, 1) : axes.slice(1);
    lock = {
      count: 0,
      original: names.map((name) => [name, style.getPropertyValue(name), style.getPropertyPriority(name)]),
    };
    locks.set(element, lock);
    style.setProperty("overflow", "hidden");
  }
  const held = lock;
  held.count += 1;
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    if (--held.count > 0) return;
    locks.delete(element);
    for (const name of axes) element.style.removeProperty(name);
    for (const [name, value, priority] of held.original) {
      if (value) element.style.setProperty(name, value, priority);
    }
  };
}
