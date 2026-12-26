/**
 * MEH-4467 (WCAG 2.4.11): a map pin that gets the keyboard focus is moved above
 * the phone sheet; a pin in view, a finger's focus and the desktop map are not.
 * On a real Leaflet map: its own move on focus starts first, and ours replaces it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import L from "leaflet";
import { PIN_CLEARANCE, liftFocusedPin } from "@/lib/map-focus-pan";

const BOX = { left: 0, top: 0, right: 390, bottom: 660, width: 390, height: 660 };
const at = (box) => () => ({ ...box, bottom: box.top + box.height, right: box.left + box.width });
let map;

/** A 40px pin at a place in the box, focused; what the map then did. */
function focusPin({ x = 200, y, keyboard = true, sheet = { top: 400, height: 260 }, card = null }) {
  document.body.innerHTML = '<div id="map"></div><div data-testid="map-bottom-sheet"></div>';
  document.querySelector('[data-testid="map-bottom-sheet"]').getBoundingClientRect = at({ left: 0, width: 390, ...sheet });
  if (card) {
    document.body.insertAdjacentHTML("beforeend", '<div data-testid="map-selected-card"></div>');
    document.querySelector('[data-testid="map-selected-card"]').getBoundingClientRect = at({ left: 0, width: 390, ...card });
  }
  const box = document.getElementById("map");
  Object.defineProperties(box, { clientWidth: { value: 390 }, clientHeight: { value: 660 } });
  box.getBoundingClientRect = () => BOX;
  map = L.map(box, { center: [32, 35], zoom: 10 });
  const pin = L.marker(map.containerPointToLatLng([x, y]), { icon: L.divIcon({ iconSize: [40, 40] }) }).addTo(map);
  const icon = pin.getElement();
  const place = () => map.latLngToContainerPoint(pin.getLatLng());
  icon.getBoundingClientRect = () => at({ left: place().x - 20, top: place().y - 20, width: 40, height: 40 })();
  const matches = icon.matches.bind(icon);
  icon.matches = (selector) => (selector === ":focus-visible" ? keyboard : matches(selector));

  // The same mark-and-consume as MapComponent's moveend listener.
  let marked = false;
  const moves = [];
  map.on("moveend", () => { moves.push(marked ? "ours" : "visitor"); marked = false; });
  box.addEventListener("focusin", (e) => liftFocusedPin(map, e.target, () => { marked = true; }));
  icon.focus();
  return () => ({ x: place().x, bottom: place().y + 20, moves });
}

beforeEach(() => { globalThis.requestAnimationFrame ??= (run) => setTimeout(run, 16); });
afterEach(() => { map?.remove(); map = null; document.body.innerHTML = ""; });

describe("liftFocusedPin", () => {
  const settled = (check) => vi.waitFor(check, { timeout: 5000 });

  it("moves a pin under the sheet to 24px above it, as our own move", async () => {
    const now = focusPin({ y: 500 });
    await settled(() => expect(now()).toMatchObject({ bottom: 400 - PIN_CLEARANCE, moves: ["ours"] }));
  });

  it("a pin outside the box: one move for both directions, and no «search this area»", async () => {
    const now = focusPin({ x: -60, y: 720 });
    // Leaflet's own move, ended by ours, and ours.
    await settled(() => expect(now()).toMatchObject({ x: 20, bottom: 400 - PIN_CLEARANCE, moves: ["ours", "ours"] }));
  });

  it("a picked business's card above the sheet is what the pin must clear", async () => {
    const now = focusPin({ y: 350, card: { top: 300, height: 90 } });
    await settled(() => expect(now().bottom).toBe(300 - PIN_CLEARANCE));
  });

  it.each([
    ["a pin already in view", { y: 200 }],
    ["a pin a finger pressed", { y: 500, keyboard: false }],
    ["the desktop map, whose sheet is not drawn", { y: 500, sheet: { top: 0, height: 0 } }],
  ])("leaves %s alone", async (_, options) => {
    const now = focusPin(options);
    await new Promise((done) => setTimeout(done, 300)); // longer than the move would take
    const after = now();
    expect(after.bottom).toBe(options.y + 20);
    expect(after.moves).toEqual([]);
  });
});
