// @ts-check
/**
 * Module:   save-bloom
 * Purpose:  The seeds that open from a heart when a business is saved: four
 *           variations (a colourful sprout, the logo's flower, a fountain of
 *           seeds, a turning ring), one per save, in a fixed order.
 * Does NOT: save anything or decide when a save happened (components/CardHeart.jsx and
 *           components/FavoriteButton.jsx call
 *           it on a save only; an unsave stays quiet; the order page plays the
 *           flower once for an order just sent, app/[locale]/order/[id]/OrderStatusClient.jsx). Does not colour the
 *           heart: it stays green (MEH-643).
 * Related:  lib/brand-seeds.js (seed shape + logo colours) ·
 *           components/BrandLoader.jsx (the other seed animation).
 * History:  Sapir 07/12/2026, thread «Add small delightful touches to the
 *           site» (picked all four variations, rotating per tap; allowed the
 *           logo's seeds to turn and open here).
 */
import { SEED_PATH, SEEDS_LIGHT, SEED_ROTATIONS } from "@/lib/brand-seeds";

export const SAVE_BLOOM_VARIANTS = ["sprout", "flower", "fountain", "ring"];

const SVG_NS = "http://www.w3.org/2000/svg";
// The stage is drawn in the logo's own unit space, 1.5 units per CSS px.
const UNITS_PER_PX = 1.5;
const T = {
  popMs: 420,
  popScale: 1.3,
  fadeFrom: 0.7,
  fallbackMs: 2500,
  easeOut: "cubic-bezier(0.22, 1, 0.36, 1)",
  easeBack: "cubic-bezier(0.34, 1.56, 0.64, 1)",
  sprout: { size: 120, ms: 1700, lift: -20, scale: 0.62, stepMs: 110, sway: 4, fanDeg: 31 },
  flower: { size: 116, ms: 1600, from: -20, to: -28, scale: 0.66, stepMs: 70 },
  fountain: { size: 160, ms: 1400, scale: 0.42, fanDeg: 35, speed: 120, rise: 170, riseStep: 25, gravity: 210, spinDeg: 140, steps: 8, fadeFrom: 0.55 },
  ring: { size: 130, ms: 1600, from: -22, to: -40, scale: 0.34, turnDeg: 150, stepMs: 40, fadeFrom: 0.6 },
};
// Order of the logo seeds across the sprout's fan, edges to middle: sand and
// sage outside, green in the middle (index into SEEDS_LIGHT).
const SPROUT_ORDER = [3, 4, 0, 1, 2];
const FOUNTAIN_ORDER = [1, 2, 0, 4, 3];
const MIDDLE = 2;

let nextIndex = 0;
/** @type {HTMLDivElement | null} */
let layerEl = null;

/** @param {string} tag @param {Record<string, string|number>} attrs @param {Element} [parent] */
function svgEl(tag, attrs, parent) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (parent) parent.appendChild(el);
  return el;
}

/** One logo seed with its highlight, tip pointing up from the origin. */
function drawSeed(parent, i) {
  const s = SEEDS_LIGHT[i];
  const g = svgEl("g", {}, parent);
  svgEl("path", { d: SEED_PATH, fill: s.fill }, g);
  if (s.highlight) svgEl("ellipse", { cx: -3, cy: -32, rx: 2.5, ry: 6, fill: s.highlight, opacity: s.highlightOpacity }, g);
  return g;
}

function canAnimate() {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  if (typeof Element === "undefined" || typeof Element.prototype.animate !== "function") return false;
  return !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/**
 * A fixed layer that clips. Absolute boxes at the edge of a phone screen would
 * otherwise widen the page and the browser zooms out (measured in the 07/12
 * mockup).
 */
function layer() {
  if (layerEl && layerEl.isConnected) return layerEl;
  layerEl = document.createElement("div");
  layerEl.setAttribute("aria-hidden", "true");
  layerEl.setAttribute("data-save-bloom-layer", "");
  Object.assign(layerEl.style, {
    position: "fixed",
    inset: "0",
    overflow: "hidden",
    pointerEvents: "none",
    zIndex: "var(--z-save-bloom)",
  });
  document.body.appendChild(layerEl);
  return layerEl;
}

/** @param {Element} target @param {number} size */
function stage(target, size) {
  const r = target.getBoundingClientRect();
  const box = document.createElement("div");
  box.setAttribute("data-save-bloom-stage", "");
  Object.assign(box.style, {
    position: "absolute",
    width: `${size}px`,
    height: `${size}px`,
    // rtl-ok: viewport coordinates from getBoundingClientRect are physical
    left: `${r.left + r.width / 2 - size / 2}px`,
    top: `${r.top + r.height / 2 - size / 2}px`,
  });
  const half = (size * UNITS_PER_PX) / 2;
  const svg = svgEl("svg", { viewBox: `${-half} ${-half} ${half * 2} ${half * 2}`, width: size, height: size, overflow: "visible" }, box);
  layer().appendChild(box);
  return { box, svg };
}

const fade = (svg, ms, from) => svg.animate([{ opacity: 1, offset: 0 }, { opacity: 1, offset: from }, { opacity: 0, offset: 1 }], { duration: ms, fill: "forwards" });

function sprout(svg) {
  const c = T.sprout;
  return SPROUT_ORDER.map((logoIdx, i) => {
    const outer = svgEl("g", { transform: `translate(0 ${c.lift}) rotate(${(i - MIDDLE) * c.fanDeg})` }, svg);
    const g = drawSeed(outer, logoIdx);
    const sway = c.sway * (i % 2 ? 1 : -1);
    return g.animate(
      [
        { transform: "translateY(8px) scale(0)" },
        { transform: `translateY(0) rotate(${sway}deg) scale(${c.scale})`, offset: 0.35 },
        { transform: `translateY(0) rotate(${-sway / 2}deg) scale(${c.scale})`, offset: 0.6 },
        { transform: `translateY(0) rotate(0deg) scale(${c.scale})` },
      ],
      { duration: c.ms, delay: Math.abs(i - MIDDLE) * c.stepMs, easing: T.easeOut, fill: "both" },
    );
  });
}

function flower(svg) {
  const c = T.flower;
  return SEED_ROTATIONS.map((rot, i) => {
    const outer = svgEl("g", { transform: `rotate(${rot})` }, svg);
    return drawSeed(outer, i).animate(
      [
        { transform: `translateY(${c.from}px) scale(0)` },
        { transform: `translateY(${c.to}px) scale(${c.scale})`, offset: 0.4 },
        { transform: `translateY(${c.to}px) scale(${c.scale})` },
      ],
      { duration: c.ms, delay: i * c.stepMs, easing: T.easeBack, fill: "both" },
    );
  });
}

function fountain(svg) {
  const c = T.fountain;
  return FOUNTAIN_ORDER.map((logoIdx, i) => {
    const angle = ((i - MIDDLE) * c.fanDeg * Math.PI) / 180;
    const vx = Math.sin(angle) * c.speed;
    const vy = -c.rise - (MIDDLE - Math.abs(i - MIDDLE)) * c.riseStep;
    const spin = (i - MIDDLE) * c.spinDeg;
    const seconds = c.ms / 1000;
    const frames = Array.from({ length: c.steps + 1 }, (_, k) => {
      const t = (k / c.steps) * seconds;
      const grow = Math.min(1, k * 2) * c.scale;
      return { transform: `translate(${vx * t}px, ${vy * t + c.gravity * t * t}px) rotate(${spin * t}deg) scale(${grow})` };
    });
    return drawSeed(svgEl("g", {}, svg), logoIdx).animate(frames, { duration: c.ms, fill: "both" });
  });
}

function ring(svg) {
  const c = T.ring;
  const spinner = svgEl("g", {}, svg);
  const turn = spinner.animate([{ transform: "rotate(0deg)" }, { transform: `rotate(${c.turnDeg}deg)` }], { duration: c.ms, easing: T.easeOut, fill: "both" });
  const seeds = SEED_ROTATIONS.map((rot, i) => {
    const outer = svgEl("g", { transform: `rotate(${rot})` }, spinner);
    return drawSeed(outer, i).animate(
      [
        { transform: `translateY(${c.from}px) rotate(180deg) scale(0)` },
        { transform: `translateY(${c.from}px) rotate(180deg) scale(${c.scale})`, offset: 0.25 },
        { transform: `translateY(${c.to}px) rotate(180deg) scale(${c.scale})` },
      ],
      { duration: c.ms, delay: i * c.stepMs, easing: T.easeOut, fill: "both" },
    );
  });
  return [turn, ...seeds];
}

const DRAW = { sprout, flower, fountain, ring };

/** The heart itself gives a small jump. */
function pop(target) {
  const icon = target.querySelector("svg") || target;
  icon.animate([{ transform: "scale(1)" }, { transform: `scale(${T.popScale})`, offset: 0.4 }, { transform: "scale(1)" }], { duration: T.popMs, easing: T.easeBack });
}

/**
 * Play the next variation (or `opts.variant`) from the middle of `target`.
 * Returns the variation played, or null when nothing was drawn (no target,
 * reduced motion, no Web Animations API).
 * @param {Element | null | undefined} target
 * @param {{ variant?: string }} [opts]
 */
export function playSaveBloom(target, opts = {}) {
  if (!target || !canAnimate()) return null;
  const name = opts.variant && opts.variant in DRAW ? opts.variant : SAVE_BLOOM_VARIANTS[nextIndex++ % SAVE_BLOOM_VARIANTS.length];
  const c = T[name];
  let box = null;
  try {
    const made = stage(target, c.size);
    box = made.box;
    const svg = made.svg;
    pop(target);
    const anims = [...DRAW[name](svg), fade(svg, c.ms, c.fadeFrom ?? T.fadeFrom)];
    const done = () => box.remove();
    // A tab in the background can hold animations; the timer clears the stage anyway.
    const timer = setTimeout(done, c.ms + T.fallbackMs);
    Promise.all(anims.map((a) => a.finished)).then(() => {
      clearTimeout(timer);
      done();
    }, done);
  } catch {
    // Decoration only: a failure here must never stop the save that follows it.
    box?.remove();
    return null;
  }
  return name;
}
