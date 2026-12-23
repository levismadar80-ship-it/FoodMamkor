/**
 * MEH-4467: a tap on a marked button before React runs is pressed again once
 * React owns it. The script itself is run here, as the page runs it. jsdom's
 * events are never trusted and that cannot be redefined, so the script's
 * listener is called with isTrusted: true. The browser half is e2e/flows/85-tap-before-ready.spec.ts.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_WAIT_MS, PREHYDRATION_TAP_SCRIPT } from "@/lib/prehydration-tap-inline";

/** The script's own click listener, taken when it registers. @type {(e: object) => void} */
let onClick;
/** A visitor's tap: the script hears it first (capture), then the page's handlers. @param {Element} el */
function tap(el, trusted = true) {
  onClick({ isTrusted: trusted, target: el });
  el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
}
/** React attaches its props to the node, and its handler answers. */
function hydrate(el) {
  el.__reactProps$test = {};
  const pressed = vi.fn();
  el.addEventListener("click", pressed);
  return pressed;
}

/** @type {HTMLElement} */ let photo;
/** @type {HTMLElement} */ let second;
/** @type {HTMLElement} */ let plain;

describe("a tap before the page is ready", () => {
  beforeAll(() => {
    const listen = vi.spyOn(document, "addEventListener").mockImplementation((type, fn, capture) => {
      expect([type, capture]).toEqual(["click", true]);
      onClick = /** @type {(e: object) => void} */ (fn);
    });
     
    new Function(PREHYDRATION_TAP_SCRIPT)();
    listen.mockRestore();
  });
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '<button id="a" data-replay-tap><img id="img"></button><button id="b" data-replay-tap></button><button id="c"></button>';
    [photo, second, plain] = ["a", "b", "c"].map((id) => document.getElementById(id));
  });
  afterEach(() => {
    vi.advanceTimersByTime(MAX_WAIT_MS + 100); // let any held tap expire
    vi.useRealTimers();
  });

  it("is pressed once, when React owns the button", () => {
    tap(document.getElementById("img")); // the tap lands on the photo inside
    vi.advanceTimersByTime(1000);
    const pressed = hydrate(photo);
    vi.advanceTimersByTime(MAX_WAIT_MS);
    expect(pressed).toHaveBeenCalledTimes(1);
  });

  it("control: with no tap, or an untrusted one, nothing is pressed", () => {
    tap(photo, false);
    const pressed = hydrate(photo);
    vi.advanceTimersByTime(MAX_WAIT_MS);
    expect(pressed).not.toHaveBeenCalled();
  });

  it("a button React already owns is left to React: no second press", () => {
    const pressed = hydrate(photo);
    tap(photo);
    vi.advanceTimersByTime(MAX_WAIT_MS);
    expect(pressed).toHaveBeenCalledTimes(1);
  });

  it("a later tap elsewhere drops the held one; on another marked button it replaces it", () => {
    tap(photo);
    tap(plain);
    let pressed = hydrate(photo);
    vi.advanceTimersByTime(1000);
    expect(pressed).not.toHaveBeenCalled();
    delete photo.__reactProps$test;
    tap(photo);
    pressed = hydrate(photo);
    tap(second);
    const pressedSecond = hydrate(second);
    pressed.mockClear();
    vi.advanceTimersByTime(1000);
    expect(pressedSecond).toHaveBeenCalledTimes(1);
    expect(pressed).not.toHaveBeenCalled();
  });

  it("a button without the mark is not pressed", () => {
    tap(plain);
    const pressed = hydrate(plain);
    vi.advanceTimersByTime(MAX_WAIT_MS);
    expect(pressed).not.toHaveBeenCalled();
  });

  it("a tap is forgotten when the page takes too long, or the button is gone", () => {
    tap(photo);
    vi.advanceTimersByTime(MAX_WAIT_MS + 100);
    const late = hydrate(photo);
    vi.advanceTimersByTime(1000);
    expect(late).not.toHaveBeenCalled();
    tap(second);
    second.remove();
    const gone = hydrate(second);
    vi.advanceTimersByTime(1000);
    expect(gone).not.toHaveBeenCalled();
  });
});
