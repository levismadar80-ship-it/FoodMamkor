import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { SEED_ROTATIONS, SEEDS_LIGHT } from "@/lib/brand-seeds";

/**
 * Save bloom — the seeds that open from a heart when a business is saved
 * (Sapir 07/12/2026, thread «Add small delightful touches to the site»).
 * Four variations, one per save, in a fixed order; nothing at all under
 * prefers-reduced-motion or where the browser has no Web Animations API.
 */

let reduced = false;
let animateCalls = 0;

function setup() {
  reduced = false;
  animateCalls = 0;
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches: query.includes("prefers-reduced-motion") ? reduced : false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  // jsdom has no Web Animations API: give every element one whose
  // animations finish at once.
  Element.prototype.animate = function animate() {
    animateCalls += 1;
    return { finished: Promise.resolve(), cancel: () => {} };
  };
}

function heartButton() {
  const b = document.createElement("button");
  b.innerHTML = '<svg width="24" height="24"></svg>';
  document.body.appendChild(b);
  return b;
}

async function freshModule() {
  vi.resetModules();
  return import("@/lib/save-bloom");
}

describe("playSaveBloom", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    setup();
  });
  afterEach(() => {
    delete Element.prototype.animate;
  });

  it("plays the four variations in order, then starts again", async () => {
    const { playSaveBloom, SAVE_BLOOM_VARIANTS } = await freshModule();
    const b = heartButton();
    const played = [1, 2, 3, 4, 5].map(() => playSaveBloom(b));
    expect(SAVE_BLOOM_VARIANTS).toEqual(["sprout", "flower", "fountain", "ring"]);
    expect(played).toEqual(["sprout", "flower", "fountain", "ring", "sprout"]);
  });

  it("draws five seeds in the logo's own colours", async () => {
    const { playSaveBloom } = await freshModule();
    playSaveBloom(heartButton(), { variant: "flower" });
    const fills = [...document.querySelectorAll("[data-save-bloom-stage] path")].map((p) => p.getAttribute("fill"));
    expect(fills.sort()).toEqual(SEEDS_LIGHT.map((s) => s.fill).sort());
  });

  it("draws in a fixed layer that clips, so a heart at the screen edge cannot widen the page", async () => {
    const { playSaveBloom } = await freshModule();
    playSaveBloom(heartButton());
    const layer = document.querySelector("[data-save-bloom-layer]");
    expect(layer.style.position).toBe("fixed");
    expect(layer.style.overflow).toBe("hidden");
    expect(layer.getAttribute("aria-hidden")).toBe("true");
    expect(layer.style.pointerEvents).toBe("none");
  });

  it("removes the seeds once the animation has finished", async () => {
    const { playSaveBloom } = await freshModule();
    playSaveBloom(heartButton());
    expect(document.querySelectorAll("[data-save-bloom-stage]")).toHaveLength(1);
    await new Promise((r) => setTimeout(r, 0));
    expect(document.querySelectorAll("[data-save-bloom-stage]")).toHaveLength(0);
  });

  it("does nothing under prefers-reduced-motion", async () => {
    const { playSaveBloom } = await freshModule();
    reduced = true;
    expect(playSaveBloom(heartButton())).toBeNull();
    expect(document.querySelector("[data-save-bloom-stage]")).toBeNull();
    expect(animateCalls).toBe(0);
  });

  it("does nothing where the browser has no Web Animations API", async () => {
    const { playSaveBloom } = await freshModule();
    delete Element.prototype.animate;
    expect(playSaveBloom(heartButton())).toBeNull();
    expect(document.querySelector("[data-save-bloom-stage]")).toBeNull();
  });

  it("does nothing without a target", async () => {
    const { playSaveBloom } = await freshModule();
    expect(playSaveBloom(null)).toBeNull();
    expect(document.querySelector("[data-save-bloom-layer]")).toBeNull();
  });

  it("a failure inside the animation returns null, never throws, and leaves no stage behind", async () => {
    const { playSaveBloom } = await freshModule();
    Element.prototype.animate = function boom() {
      throw new Error("animate failed");
    };
    expect(() => playSaveBloom(heartButton())).not.toThrow();
    expect(playSaveBloom(heartButton())).toBeNull();
    expect(document.querySelector("[data-save-bloom-stage]")).toBeNull();
  });
});

describe("openSeedMark", () => {
  const mark = () => {
    const holder = document.createElement("span");
    holder.innerHTML = `<svg data-seed-mark="light">${"<g></g>".repeat(5)}</svg>`;
    document.body.appendChild(holder);
    return holder;
  };
  beforeEach(() => {
    document.body.innerHTML = "";
    setup();
  });
  afterEach(() => {
    delete Element.prototype.animate;
  });

  it("opens the five seeds where they stand, with no second flower over them", async () => {
    const { openSeedMark } = await freshModule();
    const frames = [];
    const timings = [];
    Element.prototype.animate = (keyframes, timing) => {
      frames.push(keyframes);
      timings.push(timing);
    };
    openSeedMark(mark());
    expect(frames).toHaveLength(5);
    expect(frames.map(([, end]) => end.transform)).toEqual(SEED_ROTATIONS.map((deg) => `rotate(${deg}deg) scale(1)`));
    // One after another, and closed while it waits, so none flashes open first.
    expect(timings.every(({ delay, fill }, i) => fill === "backwards" && (i === 0 || delay > timings[i - 1].delay))).toBe(true);
    expect(document.querySelector("[data-save-bloom-stage]")).toBeNull();
  });

  it("stays still under prefers-reduced-motion and without a target", async () => {
    const { openSeedMark } = await freshModule();
    openSeedMark(null);
    reduced = true;
    openSeedMark(mark());
    expect(animateCalls).toBe(0);
  });
});
