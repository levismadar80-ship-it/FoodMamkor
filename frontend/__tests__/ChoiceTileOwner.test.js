// @ts-check
// MEH-4821 (Sapir, 1/1/2027: the same kind of choice looks the same on the
// whole site, and how does she know all of it was checked). This reads every
// screen file and finds each control that says it is picked (aria-pressed,
// aria-checked, a radio or a checkbox input). A question with a few answers is
// asked with a shared part:
//   one answer: ui/PillChoice.jsx, or ui/RadioCard.jsx when each has a line of
//   explanation · several answers: ui/ToggleChips.jsx · yes/no: ui/Switch.jsx,
//   ui/Checkbox.jsx · weekdays: ui/WeekdayChips.jsx.
// Any other file is in OTHER_JOB, with how many such controls it draws and why
// it is not that kind of question. Don't add a file to get past the test: use
// the shared part.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");

/** @type {Record<string, [number, string]>} */
const OTHER_JOB = {
  // Saved, marked or shown: one button that turns one thing on and off.
  "components/CardHeart.jsx": [1, "the heart that saves a business"],
  "components/SaveButton.jsx": [1, "the save button on a page"],
  "components/ProducerUpdatesButton.jsx": [1, "get or stop a business's updates"],
  "components/ProductsSection.jsx": [1, "the star of the top product, on its row"],
  "components/PasswordInput.jsx": [1, "the eye that shows the password"],
  "components/join/JoinFeatures.jsx": [2, "pause of the moving row, and the group card that opens its panel"],
  "components/dashboard/orders/OrderProductsCard.jsx": [1, "starts and ends picking products on the list"],
  "components/public/RecipeDetail.jsx": [1, "ticks an ingredient off while cooking"],
  "app/[locale]/favorites/FavoritesClient.jsx": [1, "opens and closes a row of favorites"],
  // Filters a list that is on the screen: the discovery chips and the filter rows.
  "components/ChipScrollRow.jsx": [1, "the shared row of discovery chips"],
  "components/PromotedServiceChips.jsx": [1, "the service chips of that row"],
  "components/FilterOption.jsx": [1, "the shared row of the filter sheet, with its count and note"],
  "components/public/ProductGroupChips.jsx": [1, "a scrolling row that filters a shop's products"],
  "components/dashboard/orders/OrdersBoard.jsx": [1, "filters the orders on the board"],
  "components/BusinessListBar.jsx": [1, "list or map view of the same results"],
  "app/[locale]/map/components/MapPane.jsx": [1, "the map's legend, which also hides a group"],
  "app/[locale]/admin/producers/AdminProducersToolbar.jsx": [1, "admin: filters the table"],
  "app/[locale]/admin/outreach/page.jsx": [1, "admin: filters the table"],
  // Picked from a picture of the thing itself, or from a long or moving list.
  "components/ReviewInviteCard.jsx": [1, "the stars of a review"],
  "components/rescue/RescueReview.jsx": [1, "the stars of a bag's review"],
  "components/CalendarView.jsx": [1, "the days of a calendar"],
  "components/CategorySelector.jsx": [1, "18 categories, each with its own glyph and description"],
  "components/CitiesAutocomplete.jsx": [1, "regions that add their towns to the field"],
  "components/ProductGroupIconPicker.jsx": [2, "a grid of glyphs to pick one from"],
  "components/ThemePicker.jsx": [1, "a small picture of each appearance"],
  "components/Header.jsx": [1, "the same appearance choice, as rows of the menu"],
  "components/icons/BrandSeedGlyph.jsx": [1, "not a control: a style that reads the button around it"],
  // Does something at once, or each answer is a whole sentence.
  "components/dashboard/RescueUpcomingDays.jsx": [1, "skips or returns one day of the bag's schedule"],
  "components/dashboard/orders/OrderStyleQuestion.jsx": [1, "fills several cards at once, each answer with its explanation"],
  "app/[locale]/producer/dashboard/edit/SpecialHoursEditor.jsx": [1, "adds a holiday row to the hours"],
  "app/[locale]/producer/dashboard/edit/cards/ReadyQuestions.jsx": [1, "adds a ready question to the page"],
  "components/join/PresenceCheck.jsx": [1, "the check's questions: one a screen, the tap goes on to the next"],
  "components/ReviewReportMenu.jsx": [1, "reasons for a report, a sentence each, in rows"],
  "components/dashboard/PhotoCoachDialog.jsx": [1, "which of two photos to keep, beside the photo"],
  "app/[locale]/admin/producers/ProducerDecisionModal.jsx": [1, "admin: reasons for a decision, a sentence each, in rows"],
  "app/[locale]/admin/approvals/ItemScreen.jsx": [1, "not a control: a selector that says where typing happens"],
};

const PICKED = /aria-pressed=|aria-checked=|type="(?:radio|checkbox)"/g;

/** @param {string} code */
const pickers = (code) => (code.match(PICKED) ?? []).length;

/** @param {string} dir @returns {string[]} */
const files = (dir) =>
  fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(`${dir}/${e.name}`) : /\.(jsx|tsx)$/.test(e.name) ? [`${dir}/${e.name}`] : [],
  );

describe("a question with a few answers uses a shared part", () => {
  const all = [...files("components"), ...files("app")].filter((f) => !f.startsWith("components/ui/"));

  it("self-test: sees a hand-drawn tile and a hand-drawn radio", () => {
    expect(pickers('<Pressable aria-pressed={on} className="rounded-lg">')).toBe(1);
    expect(pickers('<input type="radio" /><button role="radio" aria-checked={on}>')).toBe(2);
    expect(all.length).toBeGreaterThan(700);
  });

  it("every other picker is on the list, with its reason", () => {
    const found = Object.fromEntries(all.map((f) => [f, pickers(fs.readFileSync(path.join(ROOT, f), "utf8"))]).filter(([, n]) => n));
    expect(found).toEqual(Object.fromEntries(Object.entries(OTHER_JOB).map(([f, [n]]) => [f, n])));
    for (const [f, [, why]] of Object.entries(OTHER_JOB)) expect(why.length, f).toBeGreaterThan(10);
  });

  // Sapir, 1/1/2027: the dates of the order window and of the dashboard were
  // the same part in two looks. The count above can't see that, so: dates are
  // drawn by lib/use-day-tile.js in layout="strip", never as plain pills.
  const DATE_PILL = /label: (?:prepDayName|dayLabel|name)\b/;
  const choices = (/** @type {string} */ code) => code.match(/<PillChoice\b[\s\S]*?\n\s*\/>/g) ?? [];

  it("self-test: sees dates drawn as plain pills", () => {
    expect(choices("<PillChoice\n  options={days.map((d) => ({ value: d, label: prepDayName(d, locale, t) }))}\n/>").some((c) => DATE_PILL.test(c))).toBe(true);
  });

  it("a row of dates is a strip everywhere", () => {
    const code = Object.fromEntries(all.map((f) => [f, choices(fs.readFileSync(path.join(ROOT, f), "utf8"))]));
    const tiled = Object.entries(code).flatMap(([f, list]) => list.filter((c) => c.includes("...tile(")).map((c) => [f, /"strip"/.test(c)]));
    expect(Object.entries(code).filter(([, list]) => list.some((c) => DATE_PILL.test(c))).map(([f]) => f)).toEqual([]);
    expect(tiled).toHaveLength(4);
    expect(tiled.every(([, strip]) => strip)).toBe(true);
  });

  // Sapir, 1/1/2027: an answer that has a picture on the site shows it wherever
  // it is asked (how the food is received, diet, allergens, payment, channel).
  const PICTURED = /[`"'](?:diet_|allergen_|methods\.)|DIET_|t\(way\)|RECEIVE|receiveOptions|dietOptions|allergenOptions|"whatsapp"/;
  const answers = (/** @type {string} */ code) => code.match(/<(?:PillChoice|ToggleChips)\b[\s\S]*?\/>/g) ?? [];
  const bare = (/** @type {string} */ c) => PICTURED.test(c) && !/\btiles\b|\{\.\.\.choice\}/.test(c);

  it("an answer that has a picture is asked with it", () => {
    expect(bare("<PillChoice options={ways.map((way) => ({ value: way, label: t(way) }))} />")).toBe(true);
    expect(bare('<PillChoice layout="tiles" options={dietOptions} />')).toBe(false);
    expect(all.filter((f) => answers(fs.readFileSync(path.join(ROOT, f), "utf8")).some(bare))).toEqual([]);
  });
});
