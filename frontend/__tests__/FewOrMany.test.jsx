/**
 * Few or many (docs/DESIGN.md «Few or many», MEH-4821): each list below is drawn
 * with 0, 1, 3 and 10 items, opened where a tap opens it, and must not ask for a
 * choice there is not: no tabs, chips, radios or select with one option, and
 * none of its `controls` under the number of items they need.
 *
 * A new list with a choice in it gets a row in LISTS; the last test names it.
 * Real components and the real Hebrew; only the network, the session and the
 * router are stand-ins. A phone's width: jsdom answers no media query.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { EVENT_CATEGORIES } from "@/lib/event-categories";
import { FreshSwr } from "./helpers/fresh-swr";
import { NOT_DRAWN_YET } from "./helpers/few-or-many-not-drawn";
import { all, loneChoices } from "./helpers/lone-choices";
import { HeIntl } from "./helpers/render-with-he";
import { TopBar } from "./helpers/top-bar";

const net = vi.hoisted(() => ({ answer: (_url) => [], offers: [], auth: null }));
vi.mock("@/lib/api", () => ({
  default: { get: (url) => Promise.resolve({ data: net.answer(url), headers: {} }), post: () => {}, put: () => {} },
}));
vi.mock("@/lib/rescue", async (original) => ({ ...(await original()), rescueBagsEnabled: () => true, fetchOffers: async () => net.offers }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null, loading: false }), useOptionalAuth: () => net.auth }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({}), usePathname: () => "/", notFound: () => {} }));
vi.mock("@/i18n/navigation", async () => ({
  Link: (await import("./helpers/plain-link")).PlainLink,
  useRouter: () => ({ push() {}, replace() {}, prefetch() {} }),
  usePathname: () => "/",
}));

// A quiet weekday noon, so no hour of the real day changes what is on sale.
const TODAY = "2027-01-13";
vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${TODAY}T10:00:00Z`) });
vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });

const { default: DishChoiceBlock } = await import("@/components/public/DishChoiceBlock");
const { PlaceChoice } = await import("@/components/public/OrderSheetChoices");
const { SlotChoice } = await import("@/components/public/OrderSheetSlots");
const { default: RegistrationCta } = await import("@/components/RegistrationCta");
const { default: LandingListingPage } = await import("@/components/landing/LandingListingPage");
const { default: RescueList } = await import("@/components/rescue/RescueList");
const { default: ReportButton } = await import("@/components/ReportButton");
const { default: OrdersBoard } = await import("@/components/dashboard/orders/OrdersBoard");
const { default: ProducerSections } = await import("@/app/[locale]/producer/[id]/components/ProducerSections");
const { default: OrderPrepList } = await import("@/components/dashboard/orders/OrderPrepList");
const { DayChips } = await import("@/app/[locale]/producer/dashboard/orders/day/DaySheetClient");
const { default: TagsCard } = await import("@/app/[locale]/producer/dashboard/edit/TagsCard");
const { default: AddressAudienceField } = await import("@/components/dashboard/edit/AddressAudienceField");
const { default: ExperienceWhenField } = await import("@/components/ExperienceWhenField");
const { default: EventsClient } = await import("@/app/[locale]/events/EventsClient");
const { default: GroupBuysClient } = await import("@/app/[locale]/group-buys/GroupBuysClient");

const { default: HelpClient } = await import("@/app/[locale]/help/HelpClient");

const uuid = (i) => `0a000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
const some = (n, make) => Array.from({ length: n }, (_, i) => make(i));
const inDays = (days, hour = 8) => new Date(Date.parse(`${TODAY}T00:00:00Z`) + days * 86_400_000 + hour * 3_600_000).toISOString();
const noop = () => {};
const id = (testId) => `[data-testid="${testId}"]`;
const press = (testId) => fireEvent.click(screen.getByTestId(testId));
/** How many of the items called «<word> 0», «<word> 1»… are on the screen. */
const named = (word) => new Set(document.body.textContent.match(new RegExp(`${word} \\d`, "g"))).size;

const show = (ui, route) => render(<HeIntl><FreshSwr>{route && <TopBar route={route} />}{ui}</FreshSwr></HeIntl>);

const workshop = (props) => {
  show(<RegistrationCta kind="experiences" itemId="x1" title="סדנת מחמצת" isFull={false} method="site_form" {...props} />);
  press("registration-open");
};
const dish = (props) => show(<DishChoiceBlock product={{ id: "p1", name: "כריך" }} picks={{}} onChange={noop}
  orderable={{ id: "p1", name: "כריך", in_stock: true, price_min_agorot: 3000, price_max_agorot: 3000, option_groups: [], ...props }} />);

/**
 * draw(n)   puts the list on the screen with n items.
 * items()   how many it shows, read from the screen.
 * expected  how many should show, when not all n.
 * empty     what stands on the screen with 0 items; alone: with 1, for a list
 *           that may show the one item without asking about it. «body» where the
 *           part draws nothing at all: then only the controls are checked.
 * open      a tap that opens the choices.
 * controls  selector → the fewest items it may show with. With 10 it must show.
 * files     the source files this row checks.
 */
const LISTS = {
  "a category's page": {
    files: ["components/landing/LandingSort.jsx"],
    draw: (n) => show(<LandingListingPage jsonLd={null} heading="לחם" countLine={`${n} בתי עסק`} hubLabel="בתי עסק" backLabel="כל בתי העסק"
      referrer="test" chipGroups={[]} cityButton={{ filterQuery: "category=1" }}
      items={some(n, (i) => ({ id: uuid(i), name: `מאפיית בדיקה ${i}`, slug: `b${i}` }))} />),
    items: () => all("h3"),
    empty: id("landing-count-line"),
    controls: { [id("landing-sort")]: 2 },
  },
  "help topics": {
    files: ["app/[locale]/help/HelpClient.jsx"],
    counts: [1, 3, 10], // written in the code, never empty
    draw: (n) => {
      const part = (word) => [{ key: word, title: "נושא", topics: some(n, (i) => ({ id: `${word}${i}`, question: `${word} ${i}`, answer: "תשובה", words: "", link: null })) }];
      show(<HelpClient customers={part("לקוחה")} business={part("עסק")} guides={[]} guidesTitle="מדריכים" />);
    },
    items: () => named("לקוחה"),
    controls: { "[role=tab]": 1 }, // always the two parts
  },
  "workshop dates": {
    files: ["components/RegistrationCta.jsx", "components/RegistrationSessionSelect.jsx"],
    draw: (n) => workshop({ sessions: some(n, (i) => ({ date: inDays(i + 1).slice(0, 10), time: "10:00", spots_left: 5 })) }),
    items: () => all("#signup-session option:not([value=''])"),
    empty: "#signup-name", alone: "#signup-name",
    controls: { "#signup-session": 2 },
  },
  "workshop places": {
    files: ["components/RegistrationCta.jsx"],
    counts: [1, 3, 10], // no cap at all is ten places
    draw: (n) => workshop({ maxParty: n }),
    items: () => all("#signup-party option"),
    alone: "#signup-name",
    controls: { "#signup-party": 2 },
  },
  "dish choice, required": {
    files: ["components/public/DishChoiceBlock.jsx"],
    counts: [1, 3, 10], // the server refuses a group with no options
    draw: (n) => dish({ option_groups: [{ id: "g1", name: "לחם", min_select: 1, max_select: 1, max_per_option: 1, options: some(n, (i) => ({ id: `o${i}`, name: `לחם ${i}`, price_agorot: 0, in_stock: true })) }] }),
    items: () => named("לחם"),
    controls: { "fieldset input[type=radio]": 2 },
  },
  "dish sizes": {
    files: ["components/public/DishChoiceBlock.jsx"],
    draw: (n) => dish({ variants: some(n, (i) => ({ id: `v${i}`, name: `גודל ${i}`, price_agorot: 3000 + i, in_stock: true })) }),
    items: () => named("גודל"),
    empty: id("dish-add"), alone: id("dish-add"),
    controls: { [id("dish-size")]: 2 },
  },
  "order times, one day": {
    files: ["components/public/OrderSheetSlots.jsx"],
    counts: [3, 10], // OrderSheet.jsx `lone` picks a single time itself
    draw: (n) => show(<SlotChoice slots={some(n, (i) => ({ start: inDays(1, i + 5), end: inDays(1, i + 6) }))} value="" onChange={noop} onOtherTime={noop} />),
    items: () => all(`${id("order-sheet-slot")} [role=radio]`),
    controls: { [id("order-sheet-slot")]: 2 },
  },
  "order pickup places": {
    files: ["components/public/OrderSheetChoices.jsx"],
    draw: (n) => show(<PlaceChoice places={some(n, (i) => ({ id: `l${i}`, text: `נקודה ${i}` }))} value="" onChange={noop} />),
    items: () => named("נקודה"),
    empty: "body", alone: "body", // the sheet names the one place elsewhere
    controls: { [id("order-sheet-place")]: 2 },
  },
  "days to prepare for": {
    files: ["components/dashboard/orders/OrderPrepList.jsx"],
    draw: (n) => {
      const orders = [];
      const line = { product_id: "p1", variant_id: null, name: "חלה", variant_name: null, confirmed: 2, waiting: 0, limit: null };
      show(<OrderPrepList orders={orders} initial={{ orders, days: some(n, (i) => ({ day: inDays(i).slice(0, 10), lines: [line] })) }} />);
    },
    items: () => all(`${id("orders-prep-days")} [role=radio]`),
    empty: "body", alone: id("orders-prep"),
    controls: { [id("orders-prep-days")]: 2 },
  },
  "days of the day sheet": {
    files: ["app/[locale]/producer/dashboard/orders/day/DaySheetClient.jsx"],
    draw: (n) => show(<DayChips days={some(n, (i) => inDays(i).slice(0, 10))} day={TODAY} />),
    items: () => all(`${id("order-day-chips")} [role=radio]`),
    empty: "body", alone: "body",
    controls: { [id("order-day-chips")]: 2 },
  },
  "when a workshop takes place": {
    files: ["components/ExperienceWhenField.jsx"],
    counts: [3], // a fixed question: always these three answers
    draw: () => show(<ExperienceWhenField mode="single" onMode={noop} usualDays="" onUsualDays={noop} />),
    items: () => all(`${id("experience-when-mode")} [role=radio]`),
    controls: {},
  },
  "who sees a pickup address": {
    files: ["components/dashboard/edit/AddressAudienceField.jsx"],
    counts: [2], // a fixed question: always these two answers
    draw: () => show(<AddressAudienceField value="confirmed" onChange={noop} />),
    items: () => all(`${id("location-precision")} [role=radio]`),
    controls: {},
  },
  "diet questions about a business": {
    files: ["app/[locale]/producer/dashboard/edit/TagsCard.jsx"],
    counts: [3], // fixed questions: always three answers each
    draw: () => show(<TagsCard profile={{}} onSave={noop} reportDirty={noop} />),
    items: () => all(`${id("gluten_free_facility")} [role=radio]`),
    controls: {},
  },
  "surprise bags": {
    files: ["components/rescue/RescueList.jsx", "components/rescue/RescueFilterSheet.jsx"],
    draw: (n) => {
      const at = (minutes) => new Date(Date.now() + minutes * 60_000).toISOString();
      net.offers = some(n, (i) => ({
        id: uuid(i), date: TODAY, qty_left: 2, qty_total: 4, price_agorot: 1500, typical_items: [], distance_km: null,
        pickup_start: at(60), pickup_end: at(120), cancel_until: at(30),
        producer: { id: `p${i}`, name: `עסק ${i}`, city: "חיפה", location_city: "חיפה", kosher_verified: i % 2 === 0, category_slug: ["bread", "veg", "prepared"][i % 3] },
      }));
      show(<RescueList />, "/rescue");
    },
    items: () => named("עסק"),
    empty: id("rescue-list-empty"),
    // On a phone 0 or 1 bag has no «סינון» button; with 10 the controls below must be found in its sheet.
    open: async () => {
      if (all(id("header-filters-button")) === 0) return;
      press("header-filters-button");
      await screen.findByTestId("rescue-filters-sheet");
    },
    controls: { [id("rescue-filters-kosher")]: 2, [`${id("rescue-list-chips")}, [role=toolbar]`]: 2 },
  },
  "group buys": {
    files: ["app/[locale]/group-buys/GroupBuysClient.jsx"],
    draw: (n) => {
      const statuses = ["open", "funded", "fulfilled"];
      const rows = some(n, (i) => ({
        id: uuid(i), title: `מארז ${i}`, product_name: "דבש", status: statuses[i % 3], commits_count: 2, min_participants: 10, units_total: 2,
        deadline: inDays(9), price_per_unit_regular: "50", price_per_unit_group: "40", producer_name: "המכוורת",
      }));
      const of = (status) => rows.filter((row) => row.status === status);
      net.answer = (url) => ({ "/group-buys": of("open"), "/group-buys/counts": Object.fromEntries(statuses.map((s) => [s, of(s).length])) })[url] ?? [];
      show(<GroupBuysClient serverSupply={{ rescue: 1 }} />, "/group-buys");
    },
    items: () => all(`${id("group-buys-grid")} > li`),
    expected: (n) => Math.ceil(n / 3), // the page opens on the open ones
    empty: id("group-buys-empty"),
    controls: { [`${id("group-buys-desktop-status")} [role=toolbar]`]: 2 },
  },
  events: {
    files: ["app/[locale]/events/EventsClient.jsx"],
    draw: (n) => {
      net.answer = (url) => (url === "/events" ? some(n, (i) => ({
        id: uuid(i), title: `שוק ${i}`, event_date: inDays(i + 1).slice(0, 10), event_time: "10:00", city: "חיפה",
        category: EVENT_CATEGORIES[i % 3].key, price: 0, producer_name: "בית עסק", description: "",
      })) : []);
      show(<EventsClient />, "/events");
    },
    items: () => named("שוק"),
    empty: "[data-testid=events-feed] h2",
    controls: { [id("events-view-other")]: 2, [id("events-chips-category")]: 2 },
  },
  "products, most ordered": {
    files: ["app/[locale]/producer/[id]/components/ProducerSections.jsx"],
    draw: (n) => {
      // Three were ordered most: of three products, that is the whole list.
      const products = some(n, (i) => ({ id: uuid(i), name: `עוגה ${i}`, image_url: null }));
      show(<ProducerSections events={[]} similarProducers={[]} reviewsContainerRef={{ current: null }} reviewsVisible={false}
        producer={{ id: uuid(99), name: "המאפייה", slug: "bakery", products, popular_product_ids: products.slice(0, 3).map((p) => p.id) }} />);
    },
    items: () => all(id("product-row")),
    expected: (n) => Math.min(n, 8), // the rest behind «הצגת כל»
    empty: "body", // no products, no section
    controls: { [id("product-group-chips")]: 4 },
  },
  "why an item is reported": {
    files: ["components/ReportButton.jsx"],
    counts: [3], // a fixed set
    draw: () => { net.auth = { user: { name: "דנה" } }; show(<ReportButton kind="recipe" itemId="r1" />); press("report-recipe"); },
    items: () => all("input[name='item-report-category']"),
    controls: {},
  },
  "orders board": {
    files: ["components/dashboard/orders/OrdersBoard.jsx"],
    draw: (n) => show(<OrdersBoard onChanged={noop} orders={some(n, (i) => ({
      id: uuid(i), status: "confirmed", fulfilment: "pickup", slot_start: inDays(2), slot_end: inDays(2, 9),
      items: [{ name: "חלה", qty: 2, unit_price_agorot: 2800, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }],
      estimated_total_agorot: 5600, final_total_agorot: null, delivery_fee_agorot: 0, customer_name: `לקוחה ${i}`, customer_phone: "972501234567",
      created_at: inDays(-1), paid_at: null,
    }))} />),
    items: () => named("לקוחה"),
    empty: "h2, h3",
    controls: { [id("orders-search")]: 2 },
  },
};

/** What is wrong with the list on the screen, one line per problem. */
function problems({ controls }, n) {
  const early = Object.entries(controls).filter(([selector, from]) => n < from && all(selector) > 0);
  return [...loneChoices(), ...early.map(([selector, from]) => `${selector} with ${n}, needs ${from}`)];
}

/**
 * Lists that still ask for a choice there is not, as «list × items: problem». Found in the
 * 31/12/2026 sweep and fixed under MEH-4821. Only shrinks: the PR that fixes one
 * deletes its line, in the same diff, because a line whose list is already right
 * is stale and fails (MEH-4821: an exception nobody needs must not stay).
 */
const KNOWN = new Set([
  'workshop dates × 1: select: registration-session',
  'workshop dates × 1: #signup-session with 1, needs 2',
  'dish choice, required × 1: radios: dish-group',
  'dish choice, required × 1: fieldset input[type=radio] with 1, needs 2',
]);

afterEach(() => { net.answer = () => []; net.auth = null; });

describe.each(Object.entries(LISTS))("%s", (name, list) => {
  it.each(list.counts ?? [0, 1, 3, 10])("with %i", async (n) => {
    list.draw(n);
    const instead = n === 0 ? list.empty : n === 1 && list.alone;
    const wanted = list.expected?.(n) ?? n;
    const drawn = () => (instead ? all(instead) > 0 : list.items() === wanted);
    await waitFor(() => expect(drawn(), `shows ${list.items()} items, not ${wanted}`).toBe(true));
    await list.open?.();
    // The control is there when there is something to choose, so its absence below means something.
    const absent = () => (n === 10 ? Object.keys(list.controls).filter((selector) => all(selector) === 0) : []);
    await waitFor(() => expect(absent()).toEqual([]));
    const found = problems(list, n).map((problem) => `${name} × ${n}: ${problem}`);
    expect(found.filter((line) => !KNOWN.has(line))).toEqual([]);
    const stale = [...KNOWN].filter((line) => line.startsWith(`${name} × ${n}: `) && !found.includes(line));
    expect(stale, "KNOWN lines this list no longer shows: delete them").toEqual([]);
  });
});

it("every KNOWN line names a list and a count this file draws (else it is stale)", () => {
  const cases = Object.entries(LISTS).flatMap(([name, list]) => (list.counts ?? [0, 1, 3, 10]).map((n) => `${name} × ${n}: `));
  expect([...KNOWN].filter((line) => !cases.some((prefix) => line.startsWith(prefix)))).toEqual([]);
});

describe("the detector itself", () => {
  const found = (html) => { document.body.innerHTML = html; return loneChoices(); };

  it.each([
    ["tabs", '<div role="tablist" aria-label="x">', '<button role="tab">א</button>', "</div>"],
    ["radiogroup", '<div role="radiogroup" aria-label="x">', '<button role="radio">א</button>', "</div>"],
    ["chips", '<div role="toolbar" aria-label="x">', "<button>א</button>", "</div>"],
    ["select", '<select aria-label="x"><option value="">בחירה</option>', '<option value="1">א</option>', "</select>"],
    ["radios", '<fieldset aria-label="x">', '<input type="radio" />', "</fieldset>"],
  ])("names a lone choice, and leaves two alone: %s", (kind, open, option, close) => {
    expect(found(open + option + close)).toEqual([`${kind}: x`]);
    expect(found(open + option + option + close)).toEqual([]);
  });

  it("leaves a fieldset that holds ordinary fields alone", () => {
    expect(found('<fieldset aria-label="x"><input type="text" /></fieldset>')).toEqual([]);
  });
});

// Reads source files as text: which files draw a choice is not something a render can tell.
const CHOICE = /<(ChipScrollRow|PillChoice|PillTabs|DiscoverySort|SortSelect|RadioCard|ProductGroupChips|RegistrationSessionSelect)\b|role=\{?"(tablist|radiogroup|toolbar)"|<option key=/;

it("every file that draws a choice has a row in LISTS, or stands in the shrinking list", () => {
  const files = ["app", "components"].flatMap((dir) => readdirSync(dir, { recursive: true }).map((name) => join(dir, String(name))))
    .filter((file) => file.endsWith(".jsx") && !/[\\/]admin[\\/]|^components[\\/]ui[\\/]/.test(file) && CHOICE.test(readFileSync(file, "utf8")))
    .map((file) => file.replaceAll("\\", "/"));
  const drawn = new Set(Object.values(LISTS).flatMap((list) => list.files));
  expect(files.length).toBeGreaterThan(drawn.size); // the search itself works
  // A file named here is new: add a row for its list to LISTS above.
  expect(files.filter((file) => !drawn.has(file) && !NOT_DRAWN_YET.has(file))).toEqual([]);
});
