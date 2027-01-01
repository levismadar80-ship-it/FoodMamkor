/**
 * MEH-4821 (Sapir 1/1/2027): 65 files draw a window and put its X in seven
 * different places, because each window built its own top. ui/WindowHead.jsx
 * draws the title and the X on one line. This guard holds the files that still
 * place their own X: the list may only get shorter, and a new window takes
 * WindowHead.
 *
 * Cannot see: a window whose X is a word, or one that a wrapper draws. How it
 * looks is measured at night by e2e/_window-place-check.mjs.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");
const WINDOW = /role="dialog"|<Dialog[\s>]/;
const OWN_X = /<X[\s/>]/;

// Full screens whose X stands alone on a dark ground, with no title beside it.
const NO_TITLE = ["components/Lightbox.jsx", "components/VideoChip.jsx"];

// Their X is not the top of a window, or the top holds more than a title. The
// line says which, and the same X (20, thin, 44px to the finger) is drawn by hand.
const REASONED = {
  "app/[locale]/map/components/MapPickedCardPanel.jsx": "a business card on the map, with its save button beside the X",
  "app/[locale]/map/components/VisitRouteDialog.jsx": "the window uses WindowHead; this X takes a stop off the list",
  "components/ChatWidget.jsx": "the chat's top: the seed mark, the name and the X",
  "components/ExperienceSessionsField.jsx": "the X takes a date off the form",
  "components/FilterSheet.jsx": "a side panel on a computer, where it has no X at all",
  "components/HeaderSearchSheet.jsx": "the top is the search field itself",
  "components/MiniMap.jsx": "a full-screen map, its X is one of the map's buttons",
  "components/ProductsSection.jsx": "the X closes a product form inside the page",
  "components/owner-assistant/OwnerAssistantPanel.jsx": "the chat's top: the name, a new chat and the X",
};

// Each moves to WindowHead once Sapir has seen how it will look.
const STILL_OWN = [
  "app/[locale]/favorites/FavoritesShare.jsx",
  "components/AccountSheet.jsx",
  "components/HandoverChooser.jsx",
  "components/RegistrationOverlays.jsx",
  "components/public/CustomRequestSheet.jsx",
  "components/public/OrderSheet.jsx",
  "components/public/ProductSheet.jsx",
];

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(jsx|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const ownX = (src) => WINDOW.test(src) && OWN_X.test(src);
const found = ["app", "components"]
  .flatMap((d) => walk(path.join(ROOT, d)))
  .filter((f) => ownX(fs.readFileSync(f, "utf8")))
  .map((f) => path.relative(ROOT, f).split(path.sep).join("/"))
  .filter((f) => !NO_TITLE.includes(f))
  .sort();

describe("the X of a window comes from ui/WindowHead", () => {
  it("control: a window that draws its own X is seen, one that uses WindowHead is not", () => {
    expect(ownX('<Dialog onClose={x}><IconButton><X size={16} /></IconButton></Dialog>')).toBe(true);
    expect(ownX('<Dialog onClose={x}><WindowHead title="a" /></Dialog>')).toBe(false);
  });

  it("no new window places its own X, and a file that moved leaves the list", () => {
    expect(found).toEqual([...STILL_OWN, ...Object.keys(REASONED)].sort());
  });
});
