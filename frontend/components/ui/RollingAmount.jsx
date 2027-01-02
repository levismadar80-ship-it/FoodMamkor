// @ts-check
"use client";
/**
 * Module:   RollingAmount
 * Purpose:  A sum inside its sentence (the order bar's «להזמנה · 3 פריטים · 120», the total of a cart or an order)
 *           whose changed digits roll to the new ones, so a shopper sees the
 *           order grow instead of a number being swapped.
 * Shape:    the page holds plain text, before, during and after: what a screen
 *           reader reads, what is copied and the button's name never change.
 *           While it rolls, the sum alone is transparent and a hidden copy of
 *           it is drawn over the same pixels, then removed. Nothing moves
 *           around it, on the first render, or under reduced motion.
 * Does NOT: format the sum (lib/product-orders.js shekelsText) or write the
 *           sentence (messages/he.json); the caller passes both.
 * Library:  @number-flow/react does this too (MIT, about 25 KB); it keeps
 *           columns of 0–9 in the page and needs a new dependency, for two
 *           places that show a sum.
 * Related:  lib/rolling-digits.js, lib/motion-layer.js
 * History:  Sapir 23/12/2026 (creation; chose it from a clickable demo)
 */

import { useLayoutEffect, useRef } from "react";

import { canAnimate } from "@/lib/motion-layer";
import { rollingColumns } from "@/lib/rolling-digits";

const ROLL = { duration: 420, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: /** @type {const} */ ("both") };

/** @param {Text} node @param {number} index @param {DOMRect} base */
function place(node, index, base) {
  const range = document.createRange();
  range.setStart(node, index);
  range.setEnd(node, index + 1);
  const r = range.getBoundingClientRect();
  const cell = document.createElement("span");
  Object.assign(cell.style, {
    position: "absolute",
    // rtl-ok: measured viewport coordinates are physical
    left: `${r.left - base.left}px`,
    top: `${r.top - base.top}px`,
    width: `${r.width}px`,
    height: `${r.height}px`,
    lineHeight: `${r.height}px`,
    overflow: "hidden",
    textAlign: "center",
  });
  return { cell, height: r.height };
}

/**
 * @param {HTMLElement} sum the element that holds the new sum as text
 * @param {HTMLElement} stage the empty element the copy is drawn in
 * @param {string} prev
 * @returns {(() => void) | undefined} stops the roll and shows the text
 */
function roll(sum, stage, prev) {
  const node = /** @type {Text | null} */ (sum.firstChild);
  const next = node?.data ?? "";
  const columns = new Map(rollingColumns(prev, next).map((c) => [c.index, c.steps]));
  if (!node || columns.size === 0) return undefined;
  const base = stage.getBoundingClientRect();
  // Quick taps: a new roll takes the stage over, and this one's end, still on
  // its way, must not clear it.
  let live = true;
  const stop = () => {
    if (!live) return;
    live = false;
    stage.replaceChildren();
    sum.style.opacity = "";
  };
  /** @type {Promise<unknown>[]} */
  const running = [];
  [...next].forEach((char, index) => {
    const { cell, height } = place(node, index, base);
    const steps = columns.get(index);
    if (steps) {
      const strip = document.createElement("span");
      strip.style.display = "block";
      for (const d of steps) {
        const row = document.createElement("span");
        row.style.display = "block";
        row.textContent = d;
        strip.appendChild(row);
      }
      cell.appendChild(strip);
      stage.appendChild(cell);
      const up = `translateY(${-(steps.length - 1) * height}px)`;
      running.push(strip.animate([{ transform: "none" }, { transform: up }], ROLL).finished);
    } else {
      cell.textContent = char;
      stage.appendChild(cell);
    }
  });
  sum.style.opacity = "0";
  Promise.all(running).then(stop, () => {});
  return stop;
}

/**
 * @param {{ text: string, amount: string }} props
 * `text`: the whole sentence as it is shown. `amount`: the sum as it is
 * written in it; a sentence that does not hold it is drawn as it is.
 */
export default function RollingAmount({ text, amount }) {
  const sum = useRef(/** @type {HTMLSpanElement | null} */ (null));
  const stage = useRef(/** @type {HTMLSpanElement | null} */ (null));
  const shown = useRef(amount);
  useLayoutEffect(() => {
    const prev = shown.current;
    shown.current = amount;
    if (prev === amount || !sum.current || !stage.current || !canAnimate()) return undefined;
    return roll(sum.current, stage.current, prev);
  }, [amount]);
  // The last one: a count before it can be the same number (45 items, a sum of 45).
  const at = amount ? text.lastIndexOf(amount) : -1;
  if (at === -1) return text;
  return (
    <span className="relative">
      {text.slice(0, at)}
      <span ref={sum}>{amount}</span>
      {text.slice(at + amount.length)}
      <span ref={stage} aria-hidden="true" data-testid="rolling-stage" className="pointer-events-none absolute inset-0" />
    </span>
  );
}
