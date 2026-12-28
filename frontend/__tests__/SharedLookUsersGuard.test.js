/**
 * MEH-4467 — a look kept in components/ui belongs to more than one screen.
 *
 * 28/12: the list / calendar switch on /events looked unlike every other tab
 * row. Its classes sat in ui/discovery-chip.js, so it read as shared, but only
 * that one screen used them, and `no-look-on-shared` does not follow a class
 * into another file. Two checks close that gap:
 *   1. a class constant exported from components/ui has two user files or more;
 *   2. a row of tabs is drawn by ui/PillTabs or ListingHubTabs;
 *   3. «did not load» with «נסו שוב» is ui/ListLoadError (28/12: six looks).
 *   4. the «×» that closes a window is ui/CloseButton (28/12: five sizes).
 * What was there on 28/12 is frozen below: remove a name once it is fixed,
 * never add one. A name whose constant was deleted does not fail, so a PR that
 * removes it need not touch this file.
 * Blind spots, stated: a class built by a function, and a role in a variable.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");
const DIRS = ["app", "components", "lib", "hooks"];
/** The upper-case constants a file exports, with their source. @param {string} src */
const exportedConstants = (src) =>
  src.split("export const ").slice(1).map((part) => {
    const [name] = part.split(/[\s=:]/, 1);
    return { name, value: part.slice(name.length).split(";", 1)[0] };
  }).filter(({ name }) => name.length > 1 && name === name.toUpperCase());
const CLASS_START = ["bg-", "text-", "rounded", "border", "px-", "py-", "h-", "w-", "flex", "font-", "shadow"];
/** @param {string} value  the source of a constant */
const holdsClasses = (value) => value.split(/[\s"'`]/).some((word) => CLASS_START.some((start) => word.startsWith(start)));
/** On an element: not a selector, and not a line of a comment. @param {string} line */
const drawsTabs = (line) =>
  /role=\{?["'`]tablist/.test(line) && !line.includes("[role=") && !/^(\*|\/\/)/.test(line.trim());

/** A load message with its own retry button in the six lines after it. @param {string} src */
const drawsLoadError = (src) => {
  const lines = src.split("\n");
  return lines.some((line, i) =>
    (line.includes('load_error")') || line.includes('load_failed")'))
    && lines.slice(i, i + 7).some((next) => next.includes("<Button") || next.includes("<Pressable"))
    && !lines.slice(Math.max(0, i - 4), i + 7).some((near) => near.includes("LoadError") && near.includes("<")));
};

/** A close button with an «×» of its own. @param {string} src */
const drawsClose = (src) =>
  src.split("<X size=").slice(0, -1).some((before) => {
    const start = Math.max(...["<IconButton", "<Pressable", "<button"].map((tag) => before.lastIndexOf(tag)));
    if (start < 0) return false;
    const button = before.slice(start).toLowerCase();
    return !button.includes("</") && (button.includes("close") || button.includes("dismiss"));
  });

const ONE_USER = new Set([
  "SECTION_HEADING_CLASSES", "HEADING_TONE", "TEMPLATE_WIDTH",
  "TABLE_HEAD", "TABLE_HEAD_CELL", "TABLE_ROW", "SHOW_MORE_COMPACT_CLASSES",
  "DISCOVERY_PINNED_MD", "DISCOVERY_PINNED_PHONE",
  "DISCOVERY_SWITCH", "DISCOVERY_SWITCH_TAB", // both go with PR 8190
]);
const TAB_ROWS = new Set([
  "components/ui/PillTabs.jsx",
  "components/ListingHubTabs.jsx",
  "components/dashboard/orders/OrdersBoard.jsx", // the second row, under the page's PillTabs
  "app/[locale]/events/EventsClient.jsx", // goes with PR 8190
]);

const LOAD_ERRORS = new Set([
  "components/MapBottomSheet.jsx", // one line on the sheet's closed handle: a box does not fit there
  // Held by other open PRs on 28/12; they move once those land.
  "app/[locale]/my-orders/MyOrdersClient.jsx",
  "app/[locale]/admin/settings/ChecklistSettings.jsx",
  "app/[locale]/producer/dashboard/edit/LocationsEditor.jsx",
  "app/[locale]/producer/dashboard/orders/page.js",
  "components/ProductsSection.jsx",
  "components/dashboard/orders/OrderCalendarFeedCard.jsx",
  "components/dashboard/orders/OrderDestinationsCard.jsx",
  "components/dashboard/orders/OrderMonthCard.jsx",
  "components/dashboard/orders/OrderPrepList.jsx",
  "components/dashboard/orders/OrdersCalendar.jsx",
]);

const CLOSE_BUTTONS = new Set([
  "components/HeaderSearchSheet.jsx", // a word on a phone, the «×» on a computer
  "components/ChatWidget.jsx", // on the green bar of the assistant, in white
  "components/owner-assistant/OwnerAssistantPanel.jsx", // the same bar
  "components/Lightbox.jsx", // over a photo that fills the screen
  "components/MiniMap.jsx", // over a map that fills the screen
  "components/public/ProductSheet.jsx", // over the product's photo
  "components/ui/CloseButton.jsx",
  // Held by other open PRs on 28/12; they move once those land.
  "app/[locale]/map/components/MapPickedCardPanel.jsx",
  "app/[locale]/map/components/VisitRoute.jsx",
  "app/[locale]/producer/dashboard/edit/cards/DescriptionCard.jsx",
  "components/FilterSheet.jsx",
  "components/HostAddCta.jsx",
  "components/RegistrationCta.jsx",
  "components/public/CustomRequestSheet.jsx",
  "components/public/OrderSheet.jsx",
]);

function readTree() {
  const files = {};
  for (const dir of DIRS) {
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !/\.(js|jsx|mjs|ts|tsx)$/.test(entry.name) || /\.test\./.test(entry.name)) continue;
      const full = path.join(entry.parentPath ?? entry.path, entry.name);
      files[path.relative(ROOT, full).split(path.sep).join("/")] = fs.readFileSync(full, "utf8");
    }
  }
  return files;
}

/** @param {Record<string, string>} files  path → source */
function looksWithOneUser(files) {
  const found = [];
  for (const [file, src] of Object.entries(files)) {
    if (!file.startsWith("components/ui/")) continue;
    for (const { name, value } of exportedConstants(src)) {
      if (!holdsClasses(value)) continue;
      const word = new RegExp(`\\b${name}\\b`);
      const users = Object.keys(files).filter((f) => f !== file && files[f].includes(name) && word.test(files[f]));
      if (users.length < 2) found.push(name);
    }
  }
  return found;
}

/** @param {Record<string, string>} files */
const tabRows = (files) => Object.keys(files).filter((f) => files[f].split("\n").some(drawsTabs));

describe("a look in components/ui is really shared (MEH-4467)", () => {
  const files = readTree();

  it("reads the tree", () => {
    expect(Object.keys(files).length).toBeGreaterThan(500);
  });

  it("has no new class constant used by one screen only", () => {
    const fresh = looksWithOneUser(files).filter((name) => !ONE_USER.has(name));
    expect(fresh, "used by fewer than two files: keep the classes in that screen, or use the shared part that already exists").toEqual([]);
  });

  it("has no new hand-drawn row of tabs", () => {
    const fresh = tabRows(files).filter((file) => !TAB_ROWS.has(file));
    expect(fresh, "use components/ui/PillTabs").toEqual([]);
  });

  it("has no new hand-drawn «did not load»", () => {
    const fresh = Object.keys(files).filter((file) => drawsLoadError(files[file]) && !LOAD_ERRORS.has(file));
    expect(fresh, "use components/ui/ListLoadError (inline inside a card)").toEqual([]);
  });

  it("catches a hand-drawn «did not load», and leaves the shared one alone", () => {
    expect(drawsLoadError('<InlineMessage>{t("load_error")}</InlineMessage>\n<Button onClick={retry}>')).toBe(true);
    expect(drawsLoadError('<ListLoadError message={t("load_error")} onRetry={retry} />\n<Button>')).toBe(false);
  });

  it("has no new hand-drawn close «×»", () => {
    const fresh = Object.keys(files).filter((file) => drawsClose(files[file]) && !CLOSE_BUTTONS.has(file));
    expect(fresh, "use components/ui/CloseButton").toEqual([]);
  });

  it("catches a hand-drawn close, and leaves «remove» and the shared one alone", () => {
    expect(drawsClose('<IconButton label={t("close")} onClick={onClose}>\n<X size={18} />')).toBe(true);
    expect(drawsClose('<IconButton label={t("remove")} onClick={remove}><X size={14} />')).toBe(false);
    expect(drawsClose('<CloseButton label={t("close")} onClick={onClose} />')).toBe(false);
  });

  it("catches both when planted, and leaves shared ones alone", () => {
    const planted = {
      "components/ui/x.js": 'export const ONE = "flex px-2";\nexport const TWO = "bg-surface";\nexport const KEY = "tab-id";',
      "app/a.jsx": '<div role="tablist" className={ONE} /> TWO',
      "app/b.jsx": "TWO",
    };
    expect(looksWithOneUser(planted)).toEqual(["ONE"]);
    expect(tabRows(planted)).toEqual(["app/a.jsx"]);
  });
});
