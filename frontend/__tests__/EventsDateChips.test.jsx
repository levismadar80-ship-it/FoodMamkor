/**
 * MEH-3118 — date shortcuts on /events and /experiences: «היום», «מחר»,
 * «סוף השבוע». One row with the categories, right after «הכל»; one at a time;
 * tap again = off; «הכל» clears it; filtering never refetches.
 *
 * The clock is frozen (testing.md, Israel clock): today = Wednesday 2026-11-18,
 * so tomorrow = 19/11 and the weekend = Fri 20/11 + Sat 21/11.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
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
vi.mock("@/components/HostAddCta", () => ({ default: () => null }));
// The shell is not the subject; it only has to hand back the tab switch.
vi.mock("@/components/HubShell", () => ({
  default: ({ onSelect, toolbar }) => (
    <>
      <button data-testid="to-experiences" onClick={(e) => onSelect("experiences", e)}>x</button>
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

const chip = (k) => document.querySelector(`[data-key="${k}"]`);
const shown = () => ROWS.map((r) => r.id).filter((id) => screen.queryByText(`event ${id}`));
const mount = async () => {
  render(<EventsClient />, { wrapper: FreshSwr });
  await screen.findByText("event today");
};

beforeEach(() => {
  api.get.mockReset();
  api.get.mockResolvedValue({ data: ROWS });
});
afterEach(cleanup);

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

describe("the chips on the list", () => {
  // MEH-3080 (Sapir 15/12): the row is two labelled groups, «מתי» then
  // «קטגוריה»; «הכל» clears everything and opens the category group.
  it("sit in their own «מתי» group, before the categories", async () => {
    await mount();
    const keysIn = (id) => [...screen.getByTestId(id).querySelectorAll("[data-key]")].map((b) => b.dataset.key);
    expect(keysIn("events-chips-when")).toEqual(["when:today", "when:tomorrow", "when:weekend"]);
    const cats = keysIn("events-chips-category");
    expect(cats[0]).toBe("all");
    expect(cats.length).toBeGreaterThan(1);
    expect(cats.some((k) => k.startsWith("when:"))).toBe(false);
    const groups = screen.getByTestId("events-chip-groups");
    expect(groups.firstElementChild).toBe(screen.getByTestId("events-chips-when"));
    expect(screen.getByTestId("events-chips-when")).toHaveTextContent("events.list.sheet_when");
    expect(screen.getByTestId("events-chips-category")).toHaveTextContent("events.list.sheet_category");
  });

  it("each narrows the rows, with no second request", async () => {
    await mount();
    const calls = api.get.mock.calls.length;
    fireEvent.click(chip("when:today"));
    expect(shown()).toEqual(["today"]);
    fireEvent.click(chip("when:tomorrow"));
    expect(shown()).toEqual(["tomorrow"]); // one at a time
    expect(chip("when:today").dataset.active).toBe("false");
    fireEvent.click(chip("when:weekend"));
    expect(shown()).toEqual(["fri", "sat"]);
    expect(api.get.mock.calls.length).toBe(calls);
  });

  it("tap again turns it off; «הכל» clears it", async () => {
    await mount();
    fireEvent.click(chip("when:today"));
    expect(chip("all").dataset.active).toBe("false");
    fireEvent.click(chip("when:today"));
    expect(shown().length).toBe(ROWS.length);
    expect(chip("all").dataset.active).toBe("true");
    fireEvent.click(chip("when:weekend"));
    fireEvent.click(chip("all"));
    expect(shown().length).toBe(ROWS.length);
  });

  it("switching to the other tab clears the shortcut; it never reaches the URL or the API", async () => {
    await mount();
    fireEvent.click(chip("when:today"));
    expect(window.location.search).not.toContain("when");
    fireEvent.click(screen.getByTestId("to-experiences"));
    await waitFor(() => expect(chip("when:today").dataset.active).toBe("false"));
    await waitFor(() => expect(shown().length).toBe(ROWS.length));
    for (const call of api.get.mock.calls) {
      expect(JSON.stringify(call[1]?.params ?? {})).not.toContain("when");
    }
  });

  it("a shortcut with no rows is not drawn (MEH-3128)", async () => {
    api.get.mockResolvedValue({
      data: [row("today", "2026-11-18", "אחר"), row("next-fri", "2026-11-27", "טעימות")],
    });
    render(<EventsClient />, { wrapper: FreshSwr });
    await screen.findByText("event today");
    expect(chip("when:today")).not.toBeNull();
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
    render(<EventsClient />, { wrapper: FreshSwr });
    await screen.findByText("event today");
    fireEvent.click(chip("when:today"));
    fireEvent.click(chip("טעימות"));
    await waitFor(() => expect(screen.getByText("events.list.no_results_cta")).toBeTruthy());
    expect(chip("when:today")).not.toBeNull(); // the way back is still there
    expect(chip("when:today").dataset.active).toBe("true");
  });

  // MEH-4605 (finding 9, «תווית סינון באירועים»): the row holds the date
  // shortcuts and the categories, and was named «סינון לפי קטגוריה» only.
  it("the row is named for both dates and categories", async () => {
    await mount();
    expect(chip("when:today")).not.toBeNull();
    expect(screen.getByTestId("events-chip-groups")).toHaveAttribute("aria-label", "events.list.chips_aria");
    expect(screen.getByTestId("events-chip-groups")).toHaveAttribute("role", "group");
    expect(he.events.list.chips_aria).toBe("סינון לפי מועד וקטגוריה");
  });
});

it("uses the connected mobile sheet for date filters and keeps applied choices removable", async () => {
  window.history.replaceState(null, "", "/events");
  function HeaderTrigger() {
    const filters = useHeaderDiscoveryToolbar("/");
    return <button onClick={filters?.onOpen}>Open event filters</button>;
  }
  render(<><HeaderTrigger /><EventsClient /></>);
  await screen.findByText("event today");
  expect(screen.getByTestId("events-chip-groups")).toHaveClass("hidden", "md:flex");
  fireEvent.click(screen.getByRole("button", { name: "Open event filters" }));
  const refinements = await screen.findByTestId("events-sheet-refinements");
  // Review 15/12: two short headings, not one «filter by…» line under «סינון».
  expect(within(refinements).queryByText("events.list.chips_aria")).toBeNull();
  const whenGroup = within(refinements).getByTestId("events-sheet-when");
  expect(within(refinements).getByText("events.list.sheet_when")).toBeInTheDocument();
  expect(within(whenGroup).getAllByRole("button").every((b) => /when_/.test(b.textContent))).toBe(true);
  const shortcut = within(whenGroup).getByRole("button", { name: /when_tomorrow/ });
  expect(shortcut).toHaveAttribute("aria-pressed", "false");
  fireEvent.click(shortcut);
  expect(shortcut).toHaveAttribute("aria-pressed", "true");
  expect(shown()).toEqual(["tomorrow"]);
  fireEvent.click(screen.getByTestId("filter-sheet-close"));
  const applied = screen.getByTestId("events-applied-filters");
  expect(applied).toHaveTextContent("when_tomorrow");
  fireEvent.click(within(applied).getByTestId("events-active-when:tomorrow"));
  expect(shown()).toContain("today");
  expect(screen.queryByTestId("events-applied-filters")).toBeNull();
});
