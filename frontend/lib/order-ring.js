// @ts-check
"use client";

/**
 * Module:   lib/order-ring
 * Purpose:  A short two-tone chime for an open «הזמנות» tab when a new order
 *           arrives (MEH-4651). Made with the Web Audio API, no audio file.
 *           The choice is kept in localStorage ("mehamakor.orderRing").
 * Does NOT: play without a tap first: browsers block audio until a user
 *           gesture, so the toggle's click calls unlockOrderRing(). Every
 *           function fails silent where storage or Web Audio is missing.
 * History:  MEH-4651 (creation).
 */

const ORDER_RING_KEY = "mehamakor.orderRing";

/** @type {any} */
let ctx = null;

export function isRingOn() {
  try {
    // eslint-disable-next-line no-restricted-syntax -- flips only a fixed-size switch's state on the orders page (behind login); nothing moves
    return window.localStorage.getItem(ORDER_RING_KEY) === "1";
  } catch {
    // cannot read her switch: the ring stays off, the default
    return false;
  }
}

/** @param {boolean} on */
export function setRingOn(on) {
  try {
    if (on) window.localStorage.setItem(ORDER_RING_KEY, "1");
    else window.localStorage.removeItem(ORDER_RING_KEY);
  } catch {
    // Storage blocked: the choice lasts until reload only.
  }
}

/**
 * Create or resume the shared AudioContext. Call from a tap or key press: only
 * click, touchend, pointerup and keydown count as the gesture a browser wants
 * (pointerdown does not on a phone or tablet).
 * @returns {Promise<boolean>} true once the context is running
 */
export function unlockOrderRing() {
  try {
    const Ctor = window.AudioContext || /** @type {any} */ (window).webkitAudioContext;
    if (!Ctor) return Promise.resolve(false);
    if (!ctx) ctx = new Ctor();
    if (ctx.state === "running") return Promise.resolve(true);
    // iOS also has "interrupted" (a call, another app's audio).
    return Promise.resolve(ctx.resume())
      .then(() => ctx.state === "running")
      .catch(() => /* the browser refused to start audio (no tap yet): the caller shows the switch as off */ false);
  } catch {
    // No Web Audio: the ring is silent.
    return Promise.resolve(false);
  }
}

/** True when a chime would sound now (the context was unlocked by a tap). */
function isRingUnlocked() {
  return Boolean(ctx) && ctx.state === "running";
}

/** Two soft tones (E5 then A5), about 0.8 s in all. */
export function playOrderRing() {
  try {
    unlockOrderRing(); // creates the context; resumes it only after a gesture
    // A suspended context would queue the tones and play them as a late
    // burst on her next tap: an order that came long ago. Silent instead.
    if (!isRingUnlocked()) return;
    const start = ctx.currentTime;
    [[659.25, 0], [880, 0.28]].forEach(([freq, offset]) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const t0 = start + offset;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.25, t0 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.52);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.56);
    });
  } catch {
    // Silent on failure.
  }
}
