/**
 * MEH-3118 — date shortcuts on /events and /experiences: «היום», «מחר»,
 * «סוף השבוע». One row with the categories, right after «הכל»; one at a time;
 * tap again = off; «הכל» clears it; filtering never refetches.
 *
 * The clock is frozen (testing.md, Israel clock): today = Wednesday 2026-11-18,
 * so tomorrow = 19/11 and the weekend = Fri 20/11 + Sat 21/11.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, fireEvent, waitFor, within } from "@testing-library/react";
import { withTopBar } from "./helpers/top-bar";
import he from "../messages/he.json";
import api from "@/lib/api";
import { useHeaderDiscoveryToolbar } from "@/lib/mobile-discovery-toolbar";
import { matchesWhen } from "@/lib/event-date-filter";

const TODAY = "2026-11-18"; // a Wednesday
vi.mock("@/lib/israel-date", () => ({ israelToday: () => "2026-11-18" }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => ({ get: () => null, getAll: () => [] }),
}));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/",
  Link: ({ children, href, ...props }) => (
    <a href={typeof href === "string" ? href : "#"} {...props}>{children}</a>
  ),
}));
vi.mock("next-intl", () => ({
  useTranslations: (ns) => (k) => (ns ? `${ns}.${k}` : k),
  useLocale: () => "he",
}));
// Two categories, so the category chips are drawn (MEH-3124 hides them when
// only one category has rows).
const row = (id, event_date, category = "שוק") => ({
  id, title: `event ${id}`, event_date, event_time: "10:00", city: "חיפה",
  category, price: 0, producer_name: "בית עסק", description: "",
});
const ROWS = [
  row("today", "2026-11-18"), row("tomorrow", "2026-11-19"), row("fri", "2026-11-20"),
  row("sat", "2026-11-21"), row("next-sun", "2026-11-22"), row("next-fri", "2026-11-27", "קטיף"),
];
vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
vi.mock("@/components/SaveButton", () => ({ default: () => null }));
// The add CTA at the end of the list (components/HostAddCta.jsx) reads the
// session; it is not the subject here.
vi.mock("@/components/HostAddCta", () => ({ default: () => null, HostAddFooter: () => null }));
// The shell is not the subject; it only has to hand back the tab switch.
vi.mock("@/components/HubShell", () => ({
  default: ({ onSelect, toolbar }) => (
    <>
      <Pressable data-testid="to-experiences" onClick={(e) => onSelect("experiences", e)}>x</Pressable>
      {toolbar}
    </>
  ),
}));
vi.mock("@/lib/cloudinary", () => ({ optimizeCloudinary: (u) => u }));
vi.mock("@/lib/format-date", () => ({ formatEventDate: () => "" }));
vi.mock("@/components/CalendarView", () => ({ default: () => null }));
vi.mock("@/components/CitySearch", () => ({ default: () => null }));
vi.mock("@/components/ChipScrollRow", () => ({
  default: ({ chips, activeKeys, onChipClick, ariaLabel }) => (
    <div data-testid="chip-row" aria-label={ariaLabel}>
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

import EventsClient from "@/app/[locale]/events/EventsClient";
import { FreshSwr } from "./helpers/fresh-swr";
import Pressable from "@/components/ui/Pressable";

const show = withTopBar("/", FreshSwr);

const chip = (k) => document.querySelector(`[data-key="${k}"]`);
const keysIn = (testId) => [...screen.getByTestId(testId).querySelectorAll("[data-key]")].map((b) => b.dataset.key);
const shown = () => ROWS.map((r) => r.id).filter((id) => screen.queryByText(`event ${id}`));
const mount = async () => {
  show(<EventsClient />);
  await screen.findByText("event today");
};

beforeEach(() => {
  api.get.mockReset();
  api.get.mockResolvedValue({ data: ROWS });
});

describe("approved copy (MEH-3118 rows 7–9)", () => {
  it("is word for word", () => {
    expect(he.events.list.when_today).toBe("היום");
    expect(he.events.list.when_tomorrow).toBe("מחר");
    expect(he.events.list.when_weekend).toBe("סוף השבוע");
  });
});

describe("matchesWhen", () => {
  it("weekend = Friday and Saturday of this week, from any weekday", () => {
    expect(matchesWhen("2026-11-20", "weekend", TODAY)).toBe(true);
    expect(matchesWhen("2026-11-21", "weekend", TODAY)).toBe(true);
    expect(matchesWhen("2026-11-22", "weekend", TODAY)).toBe(false); // Sunday
    expect(matchesWhen("2026-11-27", "weekend", TODAY)).toBe(false); // next Friday
  });
  it("on a Friday the weekend is today and tomorrow; on a Saturday, today only", () => {
    expect(matchesWhen("2026-11-20", "weekend", "2026-11-20")).toBe(true);
    expect(matchesWhen("2026-11-21", "weekend", "2026-11-20")).toBe(true);
    expect(matchesWhen("2026-11-21", "weekend", "2026-11-21")).toBe(true);
    expect(matchesWhen("2026-11-22", "weekend", "2026-11-21")).toBe(false);
    expect(matchesWhen("2026-11-27", "weekend", "2026-11-21")).toBe(false);
  });
  it("on a Sunday the weekend is the coming Friday and Saturday", () => {
    expect(matchesWhen("2026-11-27", "weekend", "2026-11-22")).toBe(true);
    expect(matchesWhen("2026-11-28", "weekend", "2026-11-22")).toBe(true);
    expect(matchesWhen("2026-11-22", "weekend", "2026-11-22")).toBe(false);
  });
  it("today and tomorrow are exact days", () => {
    expect(matchesWhen("2026-11-18", "today", TODAY)).toBe(true);
    expect(matchesWhen("2026-11-19", "today", TODAY)).toBe(false);
    expect(matchesWhen("2026-11-19", "tomorrow", TODAY)).toBe(true);
    expect(matchesWhen("2026-11-18", "tomorrow", TODAY)).toBe(false);
  });
  it("no shortcut matches everything; an unreadable date matches none", () => {
    expect(matchesWhen("2026-11-22", null, TODAY)).toBe(true);
    expect(matchesWhen("not-a-date", "today", TODAY)).toBe(false);
  });
});

// MEH-3080 (Sapir 15/12, «הכפתורים לא נראים מסודרים»): the desktop bar is
// one row, city · «סינון» · categories · view toggle. «מתי» lives in
// «סינון», as the delivery day does on /producers; the categories stay on
// the row with «הכל» first.
const isOn = (el) => (el.dataset.active ?? el.getAttribute("aria-checked") ?? el.getAttribute("aria-pressed")) === "true";
// «סינון» loads its sheet on first open (next/dynamic), so opening waits for it.
const openFilters = async () => {
  if (screen.queryByTestId("events-sheet-when")) return;
  fireEvent.click(screen.getByTestId("header-filters-button"));
  await screen.findByTestId("events-sheet-when");
};
const when = async (k) => { await openFilters(); return screen.queryByTestId(`events-sheet-chip-${k}`); };

describe("the chips on the list", () => {
  it("«מתי» sits in «סינון»; the row holds the categories, «הכל» first", async () => {
    await mount();
    const cats = keysIn("events-chips-category");
    expect(cats[0]).toBe("all");
    expect(cats.length).toBeGreaterThan(1);
    expect(cats.some((k) => k.startsWith("when:"))).toBe(false);
    expect(chip("when:today")).toBeNull(); // not on the row
    await openFilters();
    const keys = keysIn("events-sheet-when");
    expect(keys).toEqual(["when:today", "when:tomorrow", "when:weekend"]);
    expect(screen.queryByTestId("events-sheet-category")).toBeNull(); // the row has them; not twice
  });

  it("each narrows the rows, with no second request", async () => {
    await mount();
    const calls = api.get.mock.calls.length;
    fireEvent.click(await when("when:today"));
    expect(shown()).toEqual(["today"]);
    fireEvent.click(await when("when:tomorrow"));
    expect(shown()).toEqual(["tomorrow"]); // one at a time
    expect(isOn(await when("when:today"))).toBe(false);
    fireEvent.click(await when("when:weekend"));
    expect(shown()).toEqual(["fri", "sat"]);
    expect(api.get.mock.calls.length).toBe(calls);
  });

  it("tap again turns it off; «הכל» clears it", async () => {
    await mount();
    fireEvent.click(await when("when:today"));
    expect(isOn(chip("all"))).toBe(false);
    fireEvent.click(await when("when:today"));
    expect(shown().length).toBe(ROWS.length);
    expect(isOn(chip("all"))).toBe(true);
    fireEvent.click(await when("when:weekend"));
    fireEvent.click(chip("all"));
    expect(shown().length).toBe(ROWS.length);
  });

  it("«סינון» counts a picked date", async () => {
    await mount();
    const button = screen.getByTestId("header-filters-button");
    expect(button).not.toHaveTextContent("1");
    fireEvent.click(await when("when:today"));
    expect(button).toHaveTextContent("1");
  });

  it("switching to the other tab clears the shortcut; it never reaches the URL or the API", async () => {
    await mount();
    fireEvent.click(await when("when:today"));
    expect(window.location.search).not.toContain("when");
    fireEvent.click(screen.getByTestId("to-experiences"));
    await waitFor(() => expect(shown().length).toBe(ROWS.length));
    await waitFor(async () => expect(isOn(await when("when:today"))).toBe(false));
    for (const call of api.get.mock.calls) {
      expect(JSON.stringify(call[1]?.params ?? {})).not.toContain("when");
    }
  });

  it("a shortcut with no rows is not drawn (MEH-3128)", async () => {
    api.get.mockResolvedValue({
      data: [row("today", "2026-11-18", "אחר"), row("next-fri", "2026-11-27", "טעימות")],
    });
    show(<EventsClient />);
    await screen.findByText("event today");
    expect(await when("when:today")).not.toBeNull();
    expect(chip("when:tomorrow")).toBeNull();
    expect(chip("when:weekend")).toBeNull();
  });

  it("a picked shortcut that reaches 0 stays, on the filtered-to-zero surface", async () => {
    // today is picked; then a category narrows the rows to one with no «today».
    // «אחר» / «טעימות» are in both vocabularies, so the tab does not matter.
    api.get.mockImplementation((_, cfg = {}) =>
      Promise.resolve({
        data: [].concat(cfg.params?.category ?? []).includes("טעימות")
          ? [row("next-fri", "2026-11-27", "טעימות")]
          : [row("today", "2026-11-18", "אחר"), row("next-fri", "2026-11-27", "טעימות")],
      }),
    );
    show(<EventsClient />);
    await screen.findByText("event today");
    fireEvent.click(await when("when:today"));
    fireEvent.click(chip("טעימות"));
    await screen.findByText("search.offer_scope.all_events");
    expect(await when("when:today")).not.toBeNull(); // the way back is still there
    expect(isOn(await when("when:today"))).toBe(true);
  });

  it("the category row is named for what it holds", async () => {
    await mount();
    expect(screen.getByTestId("events-chips-category").querySelector("[data-testid=chip-row]"))
      .toHaveAttribute("aria-label", "experiences.new.field_category");
  });
});

it("uses the connected mobile sheet for date filters and keeps applied choices removable", async () => {
  window.history.replaceState(null, "", "/events");
  function HeaderTrigger() {
    const filters = useHeaderDiscoveryToolbar("/");
    return <Pressable onClick={filters?.onOpen}>Open event filters</Pressable>;
  }
  show(<><HeaderTrigger /><EventsClient /></>);
  await screen.findByText("event today");
  // The phone takes city and «סינון» from the top bar; the categories stay on
  // the page, under the header, at every width (Sapir 26/12).
  expect(screen.getByTestId("events-chips-category").parentElement).not.toHaveClass("max-md:hidden");
  expect(screen.getByTestId("events-chips-category").parentElement).toHaveClass("max-md:sticky");
  fireEvent.click(screen.getByRole("button", { name: "Open event filters" }));
  const refinements = await screen.findByTestId("events-sheet-refinements");
  const whenGroup = within(refinements).getByTestId("events-sheet-when");
  expect(within(refinements).getByText("events.list.sheet_when")).toBeInTheDocument();
  expect(within(refinements).queryByTestId("events-sheet-category")).toBeNull();
  expect(within(whenGroup).getAllByRole("switch").every((b) => /when_/.test(b.textContent))).toBe(true);
  const shortcut = within(whenGroup).getByRole("switch", { name: /when_tomorrow/ });
  expect(shortcut).toHaveAttribute("aria-checked", "false");
  fireEvent.click(shortcut);
  expect(shortcut).toHaveAttribute("aria-checked", "true");
  expect(shown()).toEqual(["tomorrow"]);
  fireEvent.click(screen.getByTestId("filter-sheet-close"));
  const applied = screen.getByTestId("events-applied-filters");
  expect(applied).toHaveTextContent("when_tomorrow");
  fireEvent.click(within(applied).getByTestId("events-active-when:tomorrow"));
  expect(shown()).toContain("today");
  expect(screen.queryByTestId("events-applied-filters")).toBeNull();
});

describe("a recurring workshop's coming dates", () => {
  it("«מחר» lists a workshop whose first date passed and whose next is tomorrow", async () => {
    const weekly = { ...row("weekly", "2026-11-05"), is_recurring: true, sessions: [{ date: "2026-11-19", time: "18:00" }] };
    api.get.mockResolvedValue({ data: [...ROWS, weekly] });
    await mount();
    fireEvent.click(await when("when:tomorrow"));
    expect(await screen.findByText("event weekly")).toBeInTheDocument();
    expect(screen.queryByText("event today")).toBeNull();
  });

  it("«מחר» dates the card by tomorrow's session when there is one today too", async () => {
    const weekly = { ...row("weekly", "2026-11-05"), is_recurring: true, sessions: [{ date: "2026-11-18", time: "08:15" }, { date: "2026-11-19", time: "18:45" }] };
    api.get.mockResolvedValue({ data: [...ROWS, weekly] });
    await mount();
    fireEvent.click(await when("when:tomorrow"));
    expect(await screen.findByText("event weekly")).toBeInTheDocument();
    expect(screen.getByText(/18:45/)).toBeInTheDocument();
    expect(screen.queryByText(/08:15/)).toBeNull();
  });
});
