import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { homeReturnUrl, readHomeReturnAnchor, reconcileHomeMapReturn, stashHomeReturnPosition } from "@/lib/home-return-position";

describe("home map return anchor", () => {
  let section;
  let frames;
  let top;
  beforeEach(() => {
    document.body.innerHTML = '<section data-testid="home-minimap"></section>';
    section = document.querySelector("section");
    top = 193;
    frames = new Map();
    let next = 0;
    vi.spyOn(section, "getClientRects").mockReturnValue([{}]);
    vi.spyOn(section, "getBoundingClientRect").mockImplementation(() => ({ top }));
    vi.spyOn(window, "requestAnimationFrame").mockImplementation(fn => { frames.set(++next, fn); return next; });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(id => { frames.delete(id); });
    Object.defineProperty(window, "scrollY", { value: 1957, configurable: true });
    window.history.replaceState(null, "", "/");
    window.sessionStorage.clear();
  });
  afterEach(() => { document.body.innerHTML = ""; vi.restoreAllMocks(); });
  const tick = () => {
    const pending = [...frames.entries()];
    for (const [id, fn] of pending) { frames.delete(id); fn(0); }
  };

  it("saves the visible section for map exits and clears it on unrelated links", () => {
    stashHomeReturnPosition("map");
    expect(readHomeReturnAnchor()).toBe(193);
    stashHomeReturnPosition();
    expect(readHomeReturnAnchor()).toBeNull();
  });

  it("lets a correct native restore pass; corrects a later 35px adjustment only", () => {
    const restore = vi.fn(() => { top = 193; });
    reconcileHomeMapReturn(193, homeReturnUrl(), restore);
    tick();
    expect(restore).not.toHaveBeenCalled();
    top = 228;
    Object.defineProperty(window, "scrollY", { value: 1922, configurable: true });
    tick();
    expect(restore).toHaveBeenCalledWith(1957);
    for (let i = 0; i < 12; i++) tick();
    expect(restore).toHaveBeenCalledTimes(1);
    expect(frames.size).toBe(0);
  });

  it("does not fight touch input or apply the offset to another history URL", () => {
    const restore = vi.fn();
    top = 228;
    reconcileHomeMapReturn(193, homeReturnUrl(), restore);
    window.dispatchEvent(new Event("touchstart"));
    tick();
    expect(restore).not.toHaveBeenCalled();
    reconcileHomeMapReturn(193, "/", restore);
    window.history.replaceState(null, "", "/?city=Hayfa");
    tick();
    expect(restore).not.toHaveBeenCalled();
    expect(frames.size).toBe(0);
  });
});
