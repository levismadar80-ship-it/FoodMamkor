// @ts-check
"use client";
/**
 * Module:   use-list-fold
 * Purpose:  When a line leaves a list or comes back to it, the lines under it
 *           and everything below the list slide to their new place instead of
 *           jumping there.
 * Does NOT: hold the lines, or delay a change: the list is already the new
 *           one when this runs. Still under reduced motion.
 * Related:  components/public/OrderSheetLines.jsx (the /cart lines)
 * History:  Sapir 23/12/2026, with «ביטול» after a removed product.
 */

import { useLayoutEffect, useRef } from "react";

import { canAnimate } from "@/lib/motion-layer";

const FOLD = { duration: 240, easing: "cubic-bezier(0.22, 1, 0.36, 1)" };

/**
 * @param {string[]} keys the lines, in order; each child of the list is one
 * @param {boolean} on
 * @returns {import("react").RefObject<HTMLUListElement | null>} for the list
 */
export function useListFold(keys, on) {
  const list = useRef(/** @type {HTMLUListElement | null} */ (null));
  const last = useRef(/** @type {{ height: number, tops: Map<string, number> } | null} */ (null));
  const moving = useRef(/** @type {Animation[]} */ ([]));
  const joined = keys.join("|");
  useLayoutEffect(() => {
    const el = list.current;
    if (!el || !on) return;
    // A line taken out while the last one still folds: measure the list at rest.
    moving.current.forEach((animation) => animation.cancel());
    moving.current = [];
    const box = el.getBoundingClientRect();
    const items = [...el.children];
    const tops = new Map(keys.map((key, i) => [key, (items[i]?.getBoundingClientRect().top ?? box.top) - box.top]));
    const before = last.current;
    last.current = { height: box.height, tops };
    if (!before || before.tops.size === keys.length || !canAnimate()) return;
    const move = (/** @type {Element | undefined} */ node, /** @type {Keyframe[]} */ frames) => {
      if (node) moving.current.push(node.animate(frames, FOLD));
    };
    move(el, [{ height: `${before.height}px`, overflow: "hidden" }, { height: `${box.height}px`, overflow: "hidden" }]);
    keys.forEach((key, i) => {
      const from = before.tops.get(key);
      const to = tops.get(key) ?? 0;
      if (from === undefined) move(items[i], [{ opacity: 0 }, { opacity: 1 }]);
      else if (from !== to) move(items[i], [{ transform: `translateY(${from - to}px)` }, { transform: "none" }]);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `joined` stands for `keys`
  }, [joined, on]);
  return list;
}
