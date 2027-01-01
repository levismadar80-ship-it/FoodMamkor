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

// A question whose answers have no picture anywhere on the site. If one of them
// has an icon (lib/choice-lists.js, lib/channel-icons.js, the diet and allergen
// icons), ask it with `tiles` instead of adding the file here.
/** @type {Record<string, [number, string]>} */
const WORDS_ONLY = {
  "app/[locale]/admin/requests/page.js": [1, "admin: waiting or answered, a view of the list"],
  "app/[locale]/admin/testimonials/page.js": [1, "admin: waiting or approved, a view of the list"],
  "app/[locale]/order/[id]/OrderShabbatReminder.jsx": [1, "the days of the week"],
  "app/[locale]/producer/dashboard/edit/LocationsEditor.jsx": [1, "an exact pin or only the area"],
  "app/[locale]/producer/dashboard/edit/PaymentInfoEditor.jsx": [1, "when one pays, a time (how one pays has its icons)"],
  "app/[locale]/producer/dashboard/edit/TagsCard.jsx": [3, "yes, no or unknown about the whole business"],
  "app/[locale]/producer/dashboard/edit/cards/CuisineStylesField.jsx": [1, "cuisine styles, which have no icon on the site"],
  "app/[locale]/producer/dashboard/edit/cards/KashrutKitchenField.jsx": [1, "dairy, meat or parve, which have no icon on the site"],
  "app/[locale]/producer/dashboard/insights/page.js": [1, "a period of time"],
  "app/[locale]/producer/dashboard/offer/PostsCard.jsx": [1, "a number of days"],
  "app/[locale]/producer/dashboard/qr-card/page.js": [1, "the size of a printed card, by name"],
  "components/DiscoverySort.jsx": [1, "the order of a list"],
  "components/ExperienceWhenField.jsx": [1, "on a date or by arrangement, a time"],
  "components/MenuRowMatch.jsx": [1, "what to do with a product that exists already"],
  "components/PlaceWhenField.jsx": [1, "fixed hours or by arrangement, a time"],
  "components/PricingCalculator.jsx": [3, "how a price is counted: unit or event, unit or kilo, VAT"],
  "components/RegistrationsList.jsx": [1, "came or did not come, on each guest's row"],
  "components/dashboard/BulkPricePanel.jsx": [2, "up or down, percent or shekels"],
  "components/dashboard/RescueItemFields.jsx": [1, "why the item is left, a few words each"],
  "components/dashboard/options/OptionGroupEditor.jsx": [1, "the rule of an add-on group, a sentence each"],
  "components/dashboard/orders/OrderCustomersCard.jsx": [1, "which customers the list shows"],
  "components/dashboard/orders/OrderLate.jsx": [1, "a number of minutes"],
  "components/dashboard/orders/OrdersBoard.jsx": [1, "which kind of order the board shows"],
  "components/dashboard/orders/OrdersCalendar.jsx": [1, "week or month, a view"],
  "components/dashboard/orders/OrdersViewSwitch.jsx": [1, "list or calendar, a view"],
  "components/producer/FeedPostCanvas.jsx": [1, "the occasion of a post, which changes the picture under it"],
  "components/public/OrderSheetChoices.jsx": [1, "the business's own pickup places, by name"],
  "components/public/OrderSheetFullSlot.jsx": [1, "other hours when one is full"],
  "components/public/OrderSheetRunsOut.jsx": [1, "what to do when a product runs out, a sentence each"],
  "components/public/OrderSheetSlots.jsx": [1, "the hours of one day"],
  "components/public/ProductPriceFilter.jsx": [2, "the order of the products, and a top price"],
  "components/rescue/RescueFilterSheet.jsx": [2, "days and hours"],
  "components/rescue/RescueList.jsx": [1, "the order of a list"],
};

// A dropdown, outside the admin screens (there they filter tables). Sapir
// 1/1/2027: two questions with icons, the kind of a place and what is
// published, sat in a dropdown, and the lists above read only buttons. So every
// one is here, with why it is not tiles. A few short answers: PillChoice.
/** @type {Record<string, [number, string]>} */
const DROPDOWNS = {
  "app/[locale]/contact/ContactClient.jsx": [1, "what the message is about, a long list"],
  "app/[locale]/dev/components/page.jsx": [3, "the page that shows the parts themselves"],
  "app/[locale]/producer/dashboard/edit/ExtraHoursEditor.jsx": [1, "the kind of extra hours, repeated on each row"],
  "app/[locale]/producer/dashboard/edit/OrderCutoffPicker.jsx": [1, "a day of the week, beside its hour"],
  "app/[locale]/producer/dashboard/edit/cards/BadgeRequestForm.jsx": [1, "the certificates left to ask for, by their long names"],
  "app/[locale]/producer/dashboard/edit/cards/CityDayField.jsx": [1, "a day of the week, repeated for each town"],
  "app/[locale]/producer/dashboard/edit/cards/DeliveryBulkDay.jsx": [1, "a day of the week, for all the towns"],
  "app/[locale]/producer/dashboard/edit/cards/OffersCard.jsx": [2, "the kind of an offer, a few words each, and the unit beside a number"],
  "app/[locale]/producer/dashboard/edit/cards/OrderLeadField.jsx": [1, "a number of days"],
  "app/[locale]/register/producer/steps/ReferralSourceField.jsx": [1, "nine answers, a few words each"],
  "components/EventForm.jsx": [1, "the event's category, a long list"],
  "components/ExperienceForm.jsx": [1, "the workshop's category, a long list"],
  "components/GroupBuyProductPicker.jsx": [1, "the business's own products, by name"],
  "components/MenuReviewRow.jsx": [1, "twelve price units, beside the price on each row"],
  "components/Pagination.jsx": [1, "how many a page, a number"],
  "components/ProductGroupSuggest.jsx": [1, "the business's own groups, by name"],
  "components/ProductOrganizer.jsx": [2, "the business's own groups, by name"],
  "components/ProductPriceUnitField.jsx": [1, "twelve price units, beside the price"],
  "components/RegistrationCta.jsx": [1, "a number of people"],
  "components/RegistrationSessionSelect.jsx": [1, "the dates of a workshop, any number of them"],
  "components/ReviewCardCanvas.jsx": [1, "the business's own reviews"],
  "components/dashboard/RescueDayHoursRows.jsx": [1, "a day of the week to add"],
  "components/dashboard/RescueItemFields.jsx": [1, "the business's own products, by name"],
  "components/dashboard/RescueLeftoverCard.jsx": [1, "a number of bags"],
  "components/dashboard/RescuePublishForm.jsx": [2, "the business's own places, by name, and a number of hours"],
  "components/dashboard/RescueRoutineEditor.jsx": [1, "a number of hours"],
  "components/dashboard/orders/HoursChoice.jsx": [1, "a number of hours"],
  "components/dashboard/orders/LeadDaysField.jsx": [1, "a number of days"],
  "components/dashboard/orders/OrderDialogs.jsx": [2, "why an order is declined, a sentence each, and the free hours"],
  "components/dashboard/orders/OrderEditDialog.jsx": [1, "the business's own products, by name"],
  "components/dashboard/orders/OrderFiles.jsx": [1, "a month or a year"],
  "components/dashboard/orders/OrderScopeSelect.jsx": [1, "the business's own places, by name"],
  "components/dashboard/orders/OrderSendWhenSelect.jsx": [1, "the hour a summary is sent"],
  "components/dashboard/orders/OrderSettingsAdvanced.jsx": [2, "a number of minutes and a number of days"],
  "components/dashboard/orders/OrderSettingsCard.jsx": [1, "a number of days"],
  "components/dashboard/orders/ProductPairsField.jsx": [1, "the business's own products, by name"],
  "components/dashboard/orders/ProductsBulkBar.jsx": [1, "a number of days"],
  "components/dashboard/orders/ShippingSettings.jsx": [1, "a number of days"],
  "components/dashboard/orders/WindowRow.jsx": [2, "a day, and pickup or delivery, on every row of the hours: tiles there would make the screen very long"],
  "components/group-buy/GroupBuySafetyFields.jsx": [1, "the business's own places, by name"],
  "components/producer/FeedPostCanvas.jsx": [1, "the business's own products, by name"],
};

// A question with tiles that does not take its options from lib/choice-lists.js.
/** @type {Record<string, string>} */
const OWN_OPTIONS = {
  "app/[locale]/home/HomeFulfillmentChoice.jsx": "a filter: «delivery only» are its own words; the icons are wayIcon's",
  "components/PersonalMatchSheet.jsx": "a customer's own needs, with «none» and «does not matter»; the icons are the shared ones",
  "components/join/PresenceOpening.jsx": "where a business is found today, asked once",
  "components/mcp/McpGuide.jsx": "the AI assistants, by name only",
};

const PICKED = /aria-pressed=|aria-checked=|type="(?:radio|checkbox)"/g;

/** @param {string} code */
const pickers = (code) => (code.match(PICKED) ?? []).length;

/** @param {string} dir @returns {string[]} */
const files = (dir) =>
  fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(`${dir}/${e.name}`) : /\.(jsx?|tsx)$/.test(e.name) ? [`${dir}/${e.name}`] : [],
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
  // it is asked. This used to look for six known kinds of answer by name, so a
  // new list, or "what is there" of a place, could be drawn with words alone and
  // pass. Now a question with no picture must be here, with its reason.
  // Each tag up to its own "/>", so an icon inside its options does not end it.
  const questions = (/** @type {string} */ code) =>
    code.split(/<(?=(?:PillChoice|ToggleChips)\b)/).slice(1).map((rest) => {
      let depth = 0;
      for (let at = 0; at < rest.length; at += 1) {
        if (rest[at] === "{") depth += 1;
        else if (rest[at] === "}") depth -= 1;
        else if (depth === 0 && rest.startsWith("/>", at)) return rest.slice(0, at);
      }
      throw new Error(`no end to <${rest.slice(0, 60)}`);
    });
  const PICTURE = /\btiles\b|layout="(?:strip|pictures)"|\{\.\.\.choice\}/;
  const wordsOnly = (/** @type {string} */ code) => questions(code).filter((c) => !PICTURE.test(c)).length;

  it("self-test: sees a question with words alone", () => {
    expect(wordsOnly("return <PillChoice options={ways.map((way) => ({ value: way, label: t(way) }))} />;")).toBe(1);
    expect(wordsOnly("<ToggleChips\n options={PLACE_FEATURES.map((key) => ({ value: key, label: t(key) }))}\n/>")).toBe(1);
    expect(wordsOnly('<PillChoice layout="tiles" options={dietOptions} />')).toBe(0);
    expect(wordsOnly("<ToggleChips options={[{ icon: <Sun /> }]} tiles />")).toBe(0);
  });

  it("a question without pictures is on the list, with its reason", () => {
    const found = Object.fromEntries(all.map((f) => [f, wordsOnly(fs.readFileSync(path.join(ROOT, f), "utf8"))]).filter(([, n]) => n));
    expect(found).toEqual(Object.fromEntries(Object.entries(WORDS_ONLY).map(([f, [n]]) => [f, n])));
    for (const [f, [, why]] of Object.entries(WORDS_ONLY)) expect(why.length, f).toBeGreaterThan(10);
  });

  const dropdowns = (/** @type {string} */ code) => (code.match(/<Select(?=[\s>])/g) ?? []).length;

  it("self-test: sees a dropdown, and not the time picker", () => {
    expect(dropdowns('<Select inline size="sm"\n value={kind}><option value="bag">a</option></Select>')).toBe(1);
    expect(dropdowns('<TimeOfDaySelect value={from} /><SortSelect options={options} />')).toBe(0);
  });

  it("a dropdown is on the list, with why it is not tiles or pills", () => {
    const shown = all.filter((f) => !f.includes("/admin/"));
    const found = Object.fromEntries(shown.map((f) => [f, dropdowns(fs.readFileSync(path.join(ROOT, f), "utf8"))]).filter(([, n]) => n));
    expect(found).toEqual(Object.fromEntries(Object.entries(DROPDOWNS).map(([f, [n]]) => [f, n])));
    for (const [f, [, why]] of Object.entries(DROPDOWNS)) expect(why.length, f).toBeGreaterThan(10);
  });

  it("a question with tiles takes its options from lib/choice-lists.js", () => {
    const TILES = /\btiles\b|layout="tiles"|\{\.\.\.choice\}/;
    const own = all.filter((f) => {
      const code = fs.readFileSync(path.join(ROOT, f), "utf8");
      return questions(code).some((c) => TILES.test(c)) && !code.includes("@/lib/choice-lists");
    });
    expect(own.sort()).toEqual(Object.keys(OWN_OPTIONS).sort());
  });
});
