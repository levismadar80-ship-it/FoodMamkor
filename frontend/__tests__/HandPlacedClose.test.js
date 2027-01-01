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

// Each moves to WindowHead once Sapir has seen how it will look.
const STILL_OWN = [
  "app/[locale]/admin/AdminLayoutClient.jsx",
  "app/[locale]/favorites/FavoritesShare.jsx",
  "app/[locale]/map/components/MapPickedCardPanel.jsx",
  "app/[locale]/map/components/VisitRouteDialog.jsx",
  "components/AccountSheet.jsx",
  "components/CategoryDirectoryDialog.jsx",
  "components/ChatWidget.jsx",
  "components/ExperienceSessionsField.jsx",
  "components/FilterSheet.jsx",
  "components/HandoverChooser.jsx",
  "components/HeaderSearchSheet.jsx",
  "components/KashrutBadgeStrip.jsx",
  "components/LoginPromptModal.jsx",
  "components/MiniMap.jsx",
  "components/ProductsSection.jsx",
  "components/RegistrationOverlays.jsx",
  "components/owner-assistant/OwnerAssistantPanel.jsx",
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
    expect(found).toEqual(STILL_OWN);
  });
});
