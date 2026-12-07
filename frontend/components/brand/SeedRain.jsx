// @ts-check
"use client";

/**
 * Module:   SeedRain
 * Purpose:  Small delight 15 (MEH-4420): five quick taps on the footer logo
 *           and the logo's seeds fall gently down the screen, then go.
 *           `useSeedRainTaps()` counts the taps and returns the click handler
 *           and the rain layer to render.
 * Does NOT: carry text, take focus or catch a click — the layer is
 *           aria-hidden and pointer-events:none, portalled to <body> with no
 *           z-index (header, bottom nav and dialogs stay above it). Nothing
 *           runs under prefers-reduced-motion.
 * Related:  components/brand/Seed.jsx · lib/brand-seeds.js · globals.css
 *           `seed-rain-fall` · components/Footer.jsx (the only caller).
 * History:  MEH-4420 (creation, 07/12/2026).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Seed from "@/components/brand/Seed";
import { SEED_FILLS } from "@/lib/brand-seeds";

export const TAPS_NEEDED = 5;
export const TAP_WINDOW_MS = 2000;
export const SEED_COUNT = 24;
const FALL_MIN_MS = 1800;
const FALL_SPREAD_MS = 900;
const DELAY_SPREAD_MS = 700;
// The layer is removed after the slowest seed has landed, with a margin.
export const RAIN_TOTAL_MS = FALL_MIN_MS + FALL_SPREAD_MS + DELAY_SPREAD_MS + 200;
const SIZE_MIN_PX = 10;
const SIZE_SPREAD_PX = 8;
const DRIFT_PX = 60;
const SPIN_DEG = 540;

/** One seed's random place and motion. Called from a click, never in render. */
function makeSeed(i) {
  const r = Math.random;
  return {
    id: i,
    color: SEED_FILLS[i % SEED_FILLS.length],
    left: r() * 100,
    size: Math.round(SIZE_MIN_PX + r() * SIZE_SPREAD_PX),
    duration: Math.round(FALL_MIN_MS + r() * FALL_SPREAD_MS),
    delay: Math.round(r() * DELAY_SPREAD_MS),
    drift: Math.round((r() * 2 - 1) * DRIFT_PX),
    spin: Math.round((r() * 2 - 1) * SPIN_DEG),
    rotate: Math.round(r() * 360),
  };
}

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/** @param {{ seeds: ReturnType<typeof makeSeed>[] }} props */
function RainLayer({ seeds }) {
  return createPortal(
    <div className="seed-rain" data-seed-rain="" aria-hidden="true">
      {seeds.map((s) => (
        <span
          key={s.id}
          className="seed-rain__seed"
          style={/** @type {import("react").CSSProperties} */ ({
            insetInlineStart: `${s.left}%`,
            animationDuration: `${s.duration}ms`,
            animationDelay: `${s.delay}ms`,
            "--seed-drift": `${s.drift}px`,
            "--seed-spin": `${s.spin}deg`,
          })}
        >
          <Seed color={s.color} size={s.size} rotate={s.rotate} />
        </span>
      ))}
    </div>,
    document.body,
  );
}

/**
 * Counts quick taps on the footer logo. The first tap is an ordinary link
 * click; a second tap inside the window does not navigate again.
 * @returns {{ onClick: (e: import("react").MouseEvent) => void, rain: import("react").ReactNode }}
 */
export function useSeedRainTaps() {
  const taps = useRef(/** @type {number[]} */ ([]));
  const [seeds, setSeeds] = useState(/** @type {ReturnType<typeof makeSeed>[] | null} */ (null));

  useEffect(() => {
    if (!seeds) return undefined;
    const id = setTimeout(() => setSeeds(null), RAIN_TOTAL_MS);
    return () => clearTimeout(id);
  }, [seeds]);

  const onClick = useCallback((e) => {
    const now = Date.now();
    const recent = taps.current.filter((t) => now - t < TAP_WINDOW_MS);
    recent.push(now);
    taps.current = recent;
    if (recent.length > 1) e.preventDefault();
    if (recent.length < TAPS_NEEDED) return;
    taps.current = [];
    if (prefersReducedMotion()) return;
    setSeeds(Array.from({ length: SEED_COUNT }, (_, i) => makeSeed(i)));
  }, []);

  return { onClick, rain: seeds ? <RainLayer seeds={seeds} /> : null };
}
