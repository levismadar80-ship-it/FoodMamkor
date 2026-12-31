// @ts-check
"use client";

import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";

import { isTextEntry } from "@/lib/text-entry";

/**
 * Module:   use-visual-viewport-box
 * Purpose:  The box a `position: fixed` overlay needs to cover exactly what is
 *           on screen — the VISUAL viewport — while `active` is true.
 * Does NOT: decide anything about layout; the caller applies the box as an
 *           inline style. Not a fix for the iOS 26 fixed-bottom drift on the
 *           rest of the site (that is components/IosViewportPin.jsx).
 * Related:  components/MiniMap.jsx (fullscreen overlay); useKeyboardRoom below:
 *           ui/Dialog.jsx, ChatWidget.jsx, OwnerAssistantPanel.jsx.
 * History:  MEH-3509 — the MiniMap overlay was `fixed inset-0`, sized to the
 *           LAYOUT viewport. On an iPhone with the page pinch-zoomed (a pinch on
 *           the gesture-less inline map zooms the page) or with iOS 26 drift,
 *           the visible window is smaller than that, so the overlay's X sat
 *           off-screen and every touch inside went to Leaflet: no way out.
 *
 * `offsetTop` / `offsetLeft` are the visible window's offset inside the layout
 * viewport, which is exactly what `top` / `left` of a fixed element measure
 * from. Physical left here is viewport geometry, not text direction.
 *
 * Returns null when inactive, when the browser has no `visualViewport`, or when
 * the visible window IS the layout viewport (no zoom, no offset, full height):
 * the caller then keeps its `inset-0`, so desktop and a healthy phone render
 * exactly as before. Width is not compared on purpose: a desktop scrollbar
 * makes `vv.width` narrower than `innerWidth` with nothing wrong.
 *
 * Read through useSyncExternalStore: the box is right on the first render of
 * the overlay (no frame with the X off-screen) and no state is set in an effect.
 * The snapshot is a string, so a scroll event that moves nothing compares equal
 * and does not re-render the map.
 *
 * @param {boolean} active
 * @returns {{ top: number, left: number, width: number, height: number } | null}
 */
export function useVisualViewportBox(active) {
  const subscribe = useCallback(
    /** @param {() => void} onChange */
    (onChange) => {
      const vv = active && typeof window !== "undefined" ? window.visualViewport : null;
      if (!vv) return () => {};
      vv.addEventListener("resize", onChange);
      vv.addEventListener("scroll", onChange);
      return () => {
        vv.removeEventListener("resize", onChange);
        vv.removeEventListener("scroll", onChange);
      };
    },
    [active],
  );
  const getSnapshot = useCallback(() => (active ? snapshotKey() : ""), [active]);
  const key = useSyncExternalStore(subscribe, getSnapshot, () => "");
  return useMemo(() => {
    if (!key) return null;
    const [top, left, width, height] = key.split(",").map(Number);
    return { top, left, width, height };
  }, [key]);
}

/** The on-screen keyboard is never shorter than this; a toolbar is never taller. */
export const KEYBOARD_MIN_PX = 120;

/**
 * Where a window stands while the phone's keyboard is open, null while it is
 * closed (MEH-4467, a real Galaxy S25: the order's send button and the
 * assistant's X were behind the keyboard or above the screen). A keyboard
 * shrinks only the visual viewport; `fixed`, `vh` and `dvh` do not feel it.
 * `overlay` is for a full-screen backdrop (it still dims all of the page: the
 * iPhone shows a strip of it between the window and the keys), `panel` for a bar fixed to the
 * bottom. A page that is pinch-zoomed is left alone: a window squeezed into
 * the zoomed part could not be read.
 *
 * @param {boolean} open
 * @param {import("react").RefObject<HTMLElement | null>} [ref] a window whose
 *   fields scroll: the one being typed in is brought to its middle
 */
export function useKeyboardRoom(open, ref) {
  const box = useVisualViewportBox(open);
  const up = box !== null && window.visualViewport?.scale !== undefined
    && Math.abs(window.visualViewport.scale - 1) <= 0.01
    && window.innerHeight - box.height > KEYBOARD_MIN_PX;
  const height = up ? box.height : 0;
  useEffect(() => {
    const panel = ref?.current;
    if (!height || !panel) return undefined;
    // Fields only: a button that moved under the finger would lose the press.
    const show = () => {
      const field = document.activeElement;
      if (panel.contains(field) && isTextEntry(field)) field?.scrollIntoView?.({ block: "center" });
    };
    show();
    // «Next», or a refused send. A real iPhone 17 scrolls for the caret alone,
    // and left the field's top edge and its name above the window.
    panel.addEventListener("focusin", show);
    return () => panel.removeEventListener("focusin", show);
  }, [height, ref]);
  return up
    ? { overlay: { paddingTop: box.top, paddingBottom: Math.max(0, window.innerHeight - box.top - height) }, panel: { bottom: `calc(100% - ${box.top + height}px)`, maxHeight: height } }
    : null;
}

/** "" when there is nothing to correct, else "top,left,width,height". */
function snapshotKey() {
  const vv = typeof window === "undefined" ? null : window.visualViewport;
  if (!vv) return "";
  const shifted =
    vv.scale > 1.01 || vv.offsetTop > 1 || vv.offsetLeft > 1 || vv.height < window.innerHeight - 1;
  return shifted ? `${vv.offsetTop},${vv.offsetLeft},${vv.width},${vv.height}` : "";
}

/** Taller than any toolbar, shorter than any keyboard. */
const KEYBOARD_ROOM_PX = 120;
const ZOOM_SLACK = 0.01;

/**
 * Whether the phone's keyboard is open. It shrinks only the visual viewport, so
 * a `sticky` or `fixed` row at the bottom does not feel it: on a real iPhone 17
 * Safari's own bar covered half of a form's send button (MEH-4467). A
 * pinch-zoomed page shrinks it too, and is not a keyboard.
 *
 * @param {boolean} active listen only while the answer matters
 */
export function useKeyboardOpen(active) {
  const subscribe = useCallback(
    /** @param {() => void} onChange */
    (onChange) => {
      const vv = active ? window.visualViewport : null;
      vv?.addEventListener("resize", onChange);
      return () => vv?.removeEventListener("resize", onChange);
    },
    [active],
  );
  const read = () => {
    const vv = active ? window.visualViewport : null;
    return !!vv && Math.abs(vv.scale - 1) <= ZOOM_SLACK && window.innerHeight - vv.height > KEYBOARD_ROOM_PX;
  };
  return useSyncExternalStore(subscribe, read, () => false);
}
