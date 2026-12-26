import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import EventsClient from "@/app/[locale]/events/EventsClient";
import { EVENT_CATEGORIES } from "@/lib/event-categories";
import { FreshSwr } from "./helpers/fresh-swr";
import { requestDiscoveryLocation } from "@/lib/mobile-discovery-toolbar";
// MEH-3969: the add CTA (components/HostAddCta.jsx) reads the session.
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null, loading: false }) }));

// MEH-2559: the heart needs AuthProvider; its behaviour is SaveButton.test.jsx's.
vi.mock("@/components/SaveButton", () => ({ default: () => null }));

// MEH-1865 — /events renders TWO different zeros and used to render one surface
// for both:
//   • empty dataset      — nothing exists for this tab. Zero filter controls,
//                          the editorial empty state, a link to /producers.
//   • filtered to zero    — rows exist, the filters matched none. The filter
//                          controls STAY (hiding them traps the reader with no
//                          way back but editing the URL) + "clear filters".
//
// The matrix below is (0 rows / 1 row / many rows) × (filters off / filters on)
// per tab — cells, not two lists (CLAUDE.md § conditional-UI states). The
// absence assertions are the load-bearing half: each state must NOT render the
// other state's affordance, which is exactly what the pre-MEH-1865 component
// got wrong.
//
// Harness mirrors __tests__/EventsUrlSync.test.jsx (jsdom + a full component
// render) — only the api mock differs, because emptiness is the subject here.

let params = {}; // drives useSearchParams().get(key)

// The api mock models the two axes independently: what the endpoint returns
// with NO filter (the dataset) vs what it returns WITH one. Keeping them apart
// is what lets a test say "rows exist AND the filter matched none" — the state
// a single fixture list cannot express.
let unfilteredRows = [];
let filteredRows = [];

// MEH-3128: the date shortcuts count rows against the Israel clock; the
// fixtures sit on 2026-12-01, so «today» is frozen well before it (rule:
// clock-dependent tests freeze the clock).
vi.mock("@/lib/israel-date", () => ({ israelToday: () => "2026-11-18" }));
vi.mock("next/navigation", () => ({
  // MEH-2847: EventsClient reads the category axis with getAll (multi-select);
  // a param may be a string or an array of strings.
  useSearchParams: () => ({
    get: (k) => (k in params ? [].concat(params[k])[0] : null),
    getAll: (k) => (k in params ? [].concat(params[k]) : []),
  }),
}));
// MEH-2245: switching tab is a route change through next-intl's router;
// stub it (HANDOFF lesson: next-intl navigation under vitest needs the
// 5-line @/i18n/navigation stub, same as the Register suites).
const pushMock = vi.fn();
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/",
  Link: ({ children, href, ...props }) => (
    <a href={typeof href === "string" ? href : "#"} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("next-intl", () => ({
  useTranslations: (ns) => (k) => (ns ? `${ns}.${k}` : k),
  useLocale: () => "he",
}));
vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@phosphor-icons/react", () => {
  const Stub = () => null;
  return Object.fromEntries(
    [
      "ArrowCounterClockwise", "ArrowRight", "Basket", "ShoppingBagOpen", "CalendarBlank",
      "CalendarX", "Faders", "CookingPot", "ChalkboardTeacher", "Ticket", "ForkKnife", "MapTrifold", "Path", "Plant",
      "Plus", "Rows", "Storefront", "CaretDown", "MapPin", "Package", "PersonSimpleWalk", "Truck", "UsersThree",
      "X",
    ].map((name) => [name, Stub]),
  );
});
vi.mock("@/lib/api", () => ({
  default: {
    get: vi.fn((_endpoint, config = {}) => {
      const p = config.params || {};
      const filtered = Boolean(p.city || p.category);
      return Promise.resolve({ data: filtered ? filteredRows : unfilteredRows });
    }),
  },
}));
vi.mock("@/lib/cloudinary", () => ({ optimizeCloudinary: (u) => u }));
vi.mock("@/lib/format-date", () => ({ formatEventDate: () => "" }));
vi.mock("@/components/Breadcrumb", () => ({ default: () => null }));
vi.mock("@/components/CalendarView", () => ({ default: () => null }));
// MEH-3080: the desktop city is the row + LocationModal now. Stand-in: an
// input that picks the city the way the dialog does (onSelectCity).
vi.mock("@/components/LocationModal", () => ({
  default: ({ open, currentCity, onSelectCity }) => (
    <input data-testid="city-input" data-open={String(open)} value={currentCity} onChange={(e) => onSelectCity(e.target.value)} />
  ),
}));
vi.mock("@/components/DiscoveryEntryRow", () => ({
  // eslint-disable-next-line design-system/no-html-button -- a test double, not a control on the site
  default: ({ testId }) => <button type="button" data-testid={testId} data-filter-control="city" />,
}));
vi.mock("@/components/CitySearch", () => ({
  default: ({ value, onChange, label, id }) => (
    <input
      data-testid="city-input"
      data-filter-control="city"
      aria-label={label}
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));
// MEH-2859: the hub row grew to four tabs, two of them gated on their own
// supply fetch. Pinned OFF here so this file keeps testing exactly the
// events/experiences pair it was written for, and so the gates' requests
// do not land in this file's api.get expectations. The four-tab row has
// its own file: __tests__/ListingHubTabs.test.jsx.
vi.mock("@/lib/use-hub-nav-gate", () => ({ useHubNavGate: () => false, useHubNavGateState: () => ({ visible: !!(false), settled: true }) }));
// Sapir 23/12/2026: the places-to-visit block has its own file
// (EmptyPageBusinesses.test.jsx); here it only shows when it is mounted, and how.
vi.mock("@/components/EmptyPageBusinesses", () => ({
  default: ({ kind, more = false, exclude = [], button = "primary" }) => (
    // eslint-disable-next-line @next/next/no-html-link-for-pages, design-system/no-html-anchor, jsx-a11y/anchor-has-content -- a test double, not a control on the site
    <a href="/producers" data-testid="places-to-visit" data-kind={kind} data-more={String(more)} data-exclude={exclude.join()} data-button={button} />
  ),
}));
vi.mock("@/components/ChipScrollRow", () => ({
  // MEH-2847: EventsClient passes the selection as an `activeKeys` Set (the
  // real ChipScrollRow's multi-select prop); «הכל» is active while it is empty.
  default: ({ chips, activeKeys, onChipClick }) => (
    <div data-testid="chip-row" data-filter-control="category">
      {chips.map((c) => (
        <button
          key={c.key}
          data-key={c.key}
          data-active={String(c.key === "all" ? activeKeys.size === 0 : activeKeys.has(c.key))}
          onClick={() => onChipClick(c.key)}
        >
          {c.label}
        </button>
      ))}
    </div>
  ),
}));

const CITY = "חיפה";
const EVENT_CAT = EVENT_CATEGORIES.find((c) => c.labelKey === "harvest").key;
// MEH-3124: a category chip shows only when the category has results, and
// the row needs two categories to filter anything — so a fixture that wants
// the chips on screen spreads its rows over two categories.
const OTHER_CAT = EVENT_CATEGORIES.find((c) => c.labelKey === "market").key;
const EXPERIENCES_TAB = "events.list.tab_experiences_short";

const row = (id, category = EVENT_CAT) => ({
  id,
  title: `event ${id}`,
  event_date: "2026-09-0" + id,
  event_time: "10:00",
  city: CITY,
  category,
  price: 0,
  producer_name: "בית עסק",
  description: "",
});

// One counter for "how many filter controls does this tab render". Counting
// them (not asserting one is present) is what makes "EXACTLY 0" checkable —
// a presence assertion cannot see a control that should have been withheld.
const filterControlCount = () =>
  document.querySelectorAll("[data-filter-control]").length;

const setUrl = (url) => window.history.replaceState(null, "", url);

// Render and wait for the initial load() to settle, so no assertion reads the
// loading state by accident (rows are [] there too — a third zero that means
// neither of the two under test).
// MEH-2245: the tab is the route — /experiences mounts the same component
// with initialTab="experiences" — so the helper takes the prop, not ?tab=.
const mount = async (initialTab = "events") => {
  render(<EventsClient initialTab={initialTab} />, { wrapper: FreshSwr });
  await waitFor(() => {
    expect(screen.queryByRole("status")).toBeNull();
  });
};

beforeEach(() => {
  params = {};
  unfilteredRows = [];
  filteredRows = [];
  setUrl("/events");
});


describe("/events — empty dataset vs filtered to zero (MEH-1865)", () => {
  describe("empty dataset (0 rows, no filters)", () => {
    it("events tab: EXACTLY 0 filter controls, /producers link, no clear-filters action", async () => {
      await mount();

      expect(screen.getByTestId("events-empty-dataset")).toBeInTheDocument();
      // MEH-3466: the same disc as ui/EmptyState circle size="md" (group-buys tab).
      const disc = screen.getByTestId("events-empty-dataset").firstElementChild;
      expect(disc.className).toContain("bg-green-50");
      expect(disc.className).toContain("w-20");
      expect(filterControlCount()).toBe(0);
      const places = screen.getByTestId("places-to-visit");
      expect([places.dataset.kind, places.dataset.more, places.dataset.button]).toEqual(["visit", "false", "primary"]);
      // absence: a "clear filters" affordance here would be a no-op button and
      // a filter control on the one state that has nothing to filter.
      expect(screen.queryByTestId("events-clear-filters")).toBeNull();
      expect(screen.queryByTestId("events-no-results")).toBeNull();
    });

    it("experiences tab: EXACTLY 0 filter controls, /producers link beside the existing CTA", async () => {
      setUrl("/experiences");
      await mount("experiences");

      expect(screen.getByTestId("events-empty-dataset")).toBeInTheDocument();
      expect(filterControlCount()).toBe(0);
      // one filled button: the owner's; the way to the list is outlined
      expect(screen.getByTestId("places-to-visit").dataset.button).toBe("outlined");
      // the experiences tab keeps its own forward action — it is not a filter
      expect(screen.getByText("events.list.empty_experiences_cta")).toBeInTheDocument();
      expect(screen.queryByTestId("events-clear-filters")).toBeNull();
    });

    it.each(["events", "experiences"])("%s: the header's city button still opens the city picker", async (tab) => {
      // 22/12: an empty list registered no action, and the button did nothing.
      setUrl(`/${tab}`);
      await mount(tab);
      expect(screen.getByTestId("city-input")).toHaveAttribute("data-open", "false");
      act(() => requestDiscoveryLocation("/")); // the pathname mocked above
      expect(screen.getByTestId("city-input")).toHaveAttribute("data-open", "true");
    });

    it("both tabs still render, so the reader can cross over", async () => {
      await mount();
      expect(screen.getAllByRole("tab", { name: /tab_events|tab_experiences/ })).toHaveLength(2);
    });
  });

  describe("a short list is followed by places to visit (Sapir 23/12/2026)", () => {
    it.each([1, 2])("%i row(s): after them, without the businesses already in the list", async (n) => {
      unfilteredRows = Array.from({ length: n }, (_, i) => ({ ...row(i + 1), producer_id: `b${i + 1}` }));
      await mount();
      const places = await screen.findByTestId("places-to-visit");
      expect(places.dataset.more).toBe("true");
      expect(places.dataset.exclude).toBe(n === 1 ? "b1" : "b1,b2");
      expect(screen.getByText("event 1").compareDocumentPosition(places) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(screen.queryByTestId("events-empty-dataset")).toBeNull();
    });

    it("an experience names its business under `host`, and that one is left out too", async () => {
      unfilteredRows = [{ ...row(1), producer_id: undefined, host: { producer_id: "b9" } }];
      setUrl("/experiences");
      await mount("experiences");
      expect((await screen.findByTestId("places-to-visit")).dataset.exclude).toBe("b9");
    });

    it("3 rows: the list fills the page by itself", async () => {
      unfilteredRows = [row(1), row(2), row(3)];
      await mount();
      expect(screen.getByText("event 3")).toBeInTheDocument();
      expect(screen.queryByTestId("places-to-visit")).toBeNull();
    });

    it("1 row left by a filter: not a short list, so nothing after it", async () => {
      unfilteredRows = [row(1), row(2), row(3)];
      filteredRows = [row(1)];
      params = { city: CITY };
      setUrl(`/events?city=${CITY}`);
      await mount();
      expect(screen.getByText("event 1")).toBeInTheDocument();
      expect(screen.queryByTestId("places-to-visit")).toBeNull();
    });
  });

  describe("filtered to zero (rows exist, filters matched none)", () => {
    it("keeps its filter controls and offers the undo (city filter, seeded from the URL)", async () => {
      unfilteredRows = [row(1), row(2)];
      filteredRows = [];
      params = { city: CITY };
      setUrl(`/events?city=${CITY}`);
      await mount();

      expect(screen.getByTestId("events-no-results")).toBeInTheDocument();
      expect(screen.getByText("events.list.no_results_title")).toBeInTheDocument();
      // the trap this ticket exists to prevent: filters must NOT be hidden here
      expect(filterControlCount()).toBeGreaterThan(0);
      expect(screen.getByTestId("city-input")).toHaveValue(CITY);
      // absence: this is not the editorial empty state
      expect(screen.queryByTestId("events-empty-dataset")).toBeNull();
      expect(screen.queryByTestId("places-to-visit")).toBeNull();
    });

    it("shows what is on elsewhere under the undo (24/12/2026)", async () => {
      filteredRows = [];
      params = { city: CITY };
      setUrl(`/events?city=${CITY}`);
      render(<EventsClient initialRows={{ events: [row(1), row(2), row(3), row(4)] }} />, { wrapper: FreshSwr });
      const elsewhere = await screen.findByTestId("events-elsewhere");
      const links = within(elsewhere).getAllByRole("link").map((link) => link.getAttribute("href"));
      expect(links).toContainEqual(expect.stringContaining("/events/"));
      expect(screen.queryByText("event 4")).toBeNull(); // three rows at most
    });

    it("'clear filters' clears the tab's filters and the results come back", async () => {
      unfilteredRows = [row(1), row(2)];
      filteredRows = [];
      params = { city: CITY };
      setUrl(`/events?city=${CITY}`);
      await mount();

      fireEvent.click(screen.getByTestId("events-clear-filters"));

      await waitFor(() => {
        expect(screen.queryByTestId("events-no-results")).toBeNull();
      });
      expect(screen.getByTestId("city-input")).toHaveValue("");
      expect(screen.getByText("event 1")).toBeInTheDocument();
      expect(screen.getByText("event 2")).toBeInTheDocument();
      expect(filterControlCount()).toBeGreaterThan(0);
    });

    it("same for a category chip (the other filter axis)", async () => {
      unfilteredRows = [row(1), row(2, OTHER_CAT)];
      filteredRows = [];
      await mount();
      // start from a real dataset, then filter to zero via the chip
      expect(screen.getByText("event 1")).toBeInTheDocument();

      fireEvent.click(document.querySelector(`[data-key="${EVENT_CAT}"]`));

      await waitFor(() => {
        expect(screen.getByTestId("events-no-results")).toBeInTheDocument();
      });
      expect(filterControlCount()).toBeGreaterThan(0);
      expect(screen.queryByTestId("events-empty-dataset")).toBeNull();
    });
  });

  describe("with data — neither zero surface, chrome unchanged", () => {
    it("1 row", async () => {
      unfilteredRows = [row(1)];
      await mount();

      expect(screen.queryByTestId("events-empty-dataset")).toBeNull();
      expect(screen.queryByTestId("events-no-results")).toBeNull();
      // MEH-3124: one row = one category, and a lone category chip filters
      // nothing; MEH-3128: its date is in none of the three shortcuts — so
      // only the city search is drawn.
      expect(filterControlCount()).toBe(1);
      expect(screen.getByText("event 1")).toBeInTheDocument();
    });

    it("many rows", async () => {
      unfilteredRows = [row(1), row(2, OTHER_CAT), row(3)];
      await mount();

      expect(screen.queryByTestId("events-empty-dataset")).toBeNull();
      expect(screen.queryByTestId("events-no-results")).toBeNull();
      expect(filterControlCount()).toBe(2);
      expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(3);
    });

    it("many rows WITH a filter that matched some — still no zero surface", async () => {
      unfilteredRows = [row(1), row(2, OTHER_CAT), row(3)];
      filteredRows = [row(1), row(2, OTHER_CAT)];
      params = { city: CITY };
      setUrl(`/events?city=${CITY}`);
      await mount();

      expect(screen.queryByTestId("events-empty-dataset")).toBeNull();
      expect(screen.queryByTestId("events-no-results")).toBeNull();
      expect(filterControlCount()).toBe(2);
      expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(2);
    });
  });

  // Design pass 09/12: «הוסיפו אירוע / חוויה» is for business owners, so it
  // sits at the end of the list, not in the tab row a visitor reads first.
  describe("the add button sits after the list, not in the tab row", () => {
    it.each(["events", "experiences"])("%s, with rows", async (tab) => {
      unfilteredRows = [row(1), row(2, OTHER_CAT)];
      await mount(tab);

      const cta = screen.getByTestId("events-add-cta");
      expect(screen.getByTestId("events-add-footer")).toContainElement(cta);
      expect(cta.closest('[role="tablist"]')).toBeNull();
      // After the last row in reading order.
      const lastRow = screen.getByText("event 2");
      expect(lastRow.compareDocumentPosition(cta) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("events, empty dataset: one add button, at the end", async () => {
      await mount("events");
      expect(screen.getAllByTestId("events-add-cta")).toHaveLength(1);
      expect(screen.getByTestId("events-add-footer")).toContainElement(screen.getByTestId("events-add-cta"));
    });

    it("experiences, empty dataset: only the shelf's own add button, no end line", async () => {
      await mount("experiences");
      expect(screen.queryByTestId("events-add-footer")).toBeNull();
      expect(screen.queryByTestId("events-add-cta")).toBeNull();
      expect(screen.getAllByTestId("events-empty-add-cta")).toHaveLength(1);
    });

    it("filtered to zero: the add button still ends the page, once", async () => {
      unfilteredRows = [row(1)];
      filteredRows = [];
      params = { city: CITY };
      setUrl(`/events?city=${CITY}`);
      await mount();
      expect(screen.getByTestId("events-no-results")).toBeInTheDocument();
      expect(screen.getAllByTestId("events-add-cta")).toHaveLength(1);
      expect(screen.getByTestId("events-add-footer")).toContainElement(screen.getByTestId("events-add-cta"));
    });
  });

  describe("the two zeros are told apart, not conflated", () => {
    it("the SAME 0 rows renders the empty state without a filter and no-results with one", async () => {
      // identical response (zero rows) on both runs — only the filter differs,
      // which is the whole discrimination this ticket adds.
      unfilteredRows = [];
      filteredRows = [];
      await mount();
      expect(screen.getByTestId("events-empty-dataset")).toBeInTheDocument();
      cleanup();

      params = { city: CITY };
      setUrl(`/events?city=${CITY}`);
      await mount();
      expect(screen.getByTestId("events-no-results")).toBeInTheDocument();
      expect(screen.queryByTestId("events-empty-dataset")).toBeNull();
    });

    it("switching tabs resets the filters, so a fresh tab starts from the dataset state", async () => {
      unfilteredRows = [];
      params = { city: CITY };
      setUrl(`/events?city=${CITY}`);
      await mount();
      expect(screen.getByTestId("events-no-results")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("tab", { name: EXPERIENCES_TAB }));

      await waitFor(() => {
        expect(screen.getByTestId("events-empty-dataset")).toBeInTheDocument();
      });
      expect(filterControlCount()).toBe(0);
    });
  });
});

// MEH-3080 (Sapir 23/12): on a phone the chat launcher lay over a row's heart
// and link. The rows ask it to step aside (data-chat-hide, ChatWidget.jsx); a
// screen with nothing in it keeps the chat.
describe("the feed hides the phone chat launcher only while it holds rows", () => {
  const feed = () => screen.getByTestId("events-feed");

  it.each([
    ["0 rows", [], false],
    ["1 row", [row(1)], true],
    ["many rows", [row(1), row(2, OTHER_CAT), row(3)], true],
  ])("events, %s", async (_label, rows, hides) => {
    unfilteredRows = rows;
    await mount();
    expect(feed().hasAttribute("data-chat-hide")).toBe(hides);
  });

  it("experiences with a row hides it too", async () => {
    unfilteredRows = [row(1)];
    await mount("experiences");
    expect(feed().hasAttribute("data-chat-hide")).toBe(true);
  });

  it("filtered to zero keeps the chat", async () => {
    params = { city: CITY };
    setUrl(`/events?city=${CITY}`);
    unfilteredRows = [row(1)];
    filteredRows = [];
    await mount();
    expect(feed().hasAttribute("data-chat-hide")).toBe(false);
  });

  it("the loading skeletons hide it, so it does not show and then vanish", async () => {
    unfilteredRows = [row(1)];
    render(<EventsClient initialTab="events" />, { wrapper: FreshSwr });
    expect(feed().hasAttribute("data-chat-hide")).toBe(true);
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    expect(feed().hasAttribute("data-chat-hide")).toBe(true);
  });
});
