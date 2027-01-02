/**
 * MEH-2233 — /events and /experiences render their first list on the server.
 * (whats-on)/layout.js reads both unfiltered lists and hands them in as
 * `initialRows`; EventsClient uses the one for the tab the visit arrived on,
 * once, and only when the URL carries no filter. Everything else fetches as
 * before — which keeps MEH-3463's "one request per tab switch / Back" true
 * (e2e/flows/46-hub-tab-switch.spec.ts counts those requests).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import api from "@/lib/api";
import { renderToString } from "react-dom/server";

// Its own request is not this list's; it has its own file (EmptyPageBusinesses.test.jsx).
vi.mock("@/components/EmptyPageBusinesses", () => ({ default: () => null }));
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
  default: ({ chips, activeKeys, onChipClick }) => (
    <div data-testid="chip-row">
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


const seeded = { events: ROWS, experiences: [row("exp-1", "2026-11-19", "סדנה")] };

beforeEach(() => {
  api.get.mockReset();
  api.get.mockResolvedValue({ data: ROWS });
  window.history.replaceState(null, "", "/");
});

describe("server-first list (MEH-2233)", () => {
  it("the server HTML already holds the rows — no skeleton", () => {
    const html = renderToString(<EventsClient initialRows={seeded} />);
    expect(html).toContain("event today");
    expect(html).not.toContain('aria-busy="true"');
  });

  it("rows under a month heading keep their month for screen readers only", () => {
    const view = renderToString(<EventsClient initialRows={seeded} />);
    // The date words are mocked empty here, so the cell itself is what is held.
    expect(view.match(/<span class="sr-only"><\/span>/g)).toHaveLength(ROWS.length);
    expect(view).not.toContain('<span class="text-xs text-fg-muted"></span>');
  });

  // MEH-4109: the chip row in the server HTML is the row that stays. Before,
  // the server drew every category and the browser dropped the empty ones.
  it("the server HTML draws only the category chips that have a row", () => {
    const html = renderToString(<EventsClient initialRows={seeded} />);
    expect(html).toContain('data-key="שוק"');
    expect(html).toContain('data-key="קטיף"');
    expect(html).not.toContain('data-key="טעימות"');
    expect(html).not.toContain('data-key="אחר"');
  });

  it("server rows of one category: the server HTML draws no category chip (0 to choose between)", () => {
    const html = renderToString(<EventsClient initialRows={{ events: [row("a", "2026-11-18"), row("b", "2026-11-19")], experiences: null }} />);
    expect(html).toContain("event a");
    expect(html).not.toContain('data-key="שוק"');
    expect(html).not.toContain('data-key="טעימות"');
  });

  // The KNOWN row of e2e/flows/57-first-frame-controls.spec.ts (MEH-4821). Once
  // this chip stays in place, delete that row and this test.
  it("a category that is gone from the browser's answer loses its chip after the first frame", async () => {
    api.get.mockResolvedValue({ data: [row("a", "2026-11-18"), row("b", "2026-11-19", "טעימות")] });
    render(<EventsClient initialRows={seeded} />, { wrapper: FreshSwr });
    const chips = () => screen.queryAllByRole("button", { name: /events\.categories\./ }).map((chip) => chip.textContent);
    const first = chips();
    expect(first.length).toBeGreaterThan(2);
    await waitFor(() => expect(first.filter((label) => !chips().includes(label))).toHaveLength(1));
  });

  it("with no server rows the server HTML is the skeleton, as before", () => {
    const html = renderToString(<EventsClient initialRows={{ events: null, experiences: null }} />);
    expect(html).not.toContain("event today");
    expect(html).toContain('aria-busy="true"');
  });

  it("an unfiltered arrival shows the server rows, then refreshes them without the skeleton", async () => {
    api.get.mockResolvedValue({ data: [row("fresh", "2026-11-20")] });
    const { container } = render(<EventsClient initialRows={seeded} />, { wrapper: FreshSwr });
    expect(screen.getByText("event today")).toBeTruthy();
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(1));
    expect(api.get.mock.calls[0][0]).toBe("/events");
    expect(api.get.mock.calls[0][1].params).toEqual({});
    expect(container.querySelector('[aria-busy="true"]')).toBeNull();
    // the fresh answer replaces the cached one (a Back replays an old list)
    expect(await screen.findByText("event fresh")).toBeTruthy();
    expect(screen.queryByText("event today")).toBeNull();
  });

  it("a failed quiet refresh keeps the server rows, with no error state", async () => {
    api.get.mockRejectedValue(new Error("offline"));
    render(<EventsClient initialRows={seeded} />, { wrapper: FreshSwr });
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByText("event today")).toBeTruthy();
    expect(screen.queryByTestId("events-load-error")).toBeNull();
  });

  // 26/12 (MEH-4239): a link with ?city= drew the whole site's categories and
  // dropped the ones with nothing in that town when its list arrived.
  it("?city=: while the town's list loads, the chips are already the town's own", async () => {
    window.history.replaceState(null, "", "/?city=%D7%97%D7%99%D7%A4%D7%94"); // חיפה, the town of row()
    api.get.mockReturnValue(new Promise(() => {}));
    const elsewhere = { ...row("far", "2026-11-19", "טעימות"), city: "אילת" };
    render(<EventsClient initialRows={{ events: [...ROWS, elsewhere], experiences: null }} />, { wrapper: FreshSwr });
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(1));
    const chips = within(screen.getByTestId("chip-row"));
    const names = chips.getAllByRole("button").map((b) => b.textContent);
    expect(names).toContain("events.categories.market");
    expect(names).toContain("events.categories.harvest");
    expect(names).not.toContain("events.categories.tasting");
  });

  it("?city= in the town's other spelling finds the same rows", async () => {
    window.history.replaceState(null, "", `/?city=${encodeURIComponent("קרית גת")}`);
    api.get.mockReturnValue(new Promise(() => {}));
    const inTown = ROWS.map((one) => ({ ...one, city: "קריית גת" }));
    const elsewhere = { ...row("far", "2026-11-19", "טעימות"), city: "אילת" };
    render(<EventsClient initialRows={{ events: [...inTown, elsewhere], experiences: null }} />, { wrapper: FreshSwr });
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(1));
    const names = within(screen.getByTestId("chip-row")).getAllByRole("button").map((b) => b.textContent);
    expect(names).toContain("events.categories.harvest");
    expect(names).not.toContain("events.categories.tasting");
  });

  it("?city= with a category: the answer does not bring back categories the town lacks", async () => {
    window.history.replaceState(null, "", `/?city=${encodeURIComponent("חיפה")}&category=${encodeURIComponent("קטיף")}`);
    api.get.mockResolvedValue({ data: [row("only", "2026-11-27", "קטיף")] });
    const elsewhere = { ...row("far", "2026-11-19", "טעימות"), city: "אילת" };
    render(<EventsClient initialRows={{ events: [...ROWS, elsewhere], experiences: null }} />, { wrapper: FreshSwr });
    expect(await screen.findByText("event only")).toBeVisible();
    const names = within(screen.getByTestId("chip-row")).getAllByRole("button").map((b) => b.textContent);
    expect(names).toEqual(expect.arrayContaining(["events.categories.market", "events.categories.harvest"]));
    expect(names).not.toContain("events.categories.tasting");
    expect(names).not.toContain("events.categories.other");
  });

  it("an arrival with a filter in the URL fetches, with that filter", async () => {
    window.history.replaceState(null, "", "/?city=%D7%97%D7%99%D7%A4%D7%94");
    render(<EventsClient initialRows={seeded} />, { wrapper: FreshSwr });
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(1));
    expect(api.get.mock.calls[0][0]).toBe("/events");
    expect(api.get.mock.calls[0][1].params.city).toBe("חיפה");
  });

  // The live site on 26/12/2026: no events at all, and a link with ?city=. The
  // town's row had no place in the HTML, so the page moved 106px on a phone.
  it("a link with a city to an empty tab: the town's place is in the HTML", async () => {
    const empty = { events: [], experiences: [] };
    expect(renderToString(<EventsClient initialRows={empty} />)).toContain("data-offer-city-slot");
    window.history.replaceState(null, "", "/?city=%D7%97%D7%99%D7%A4%D7%94");
    api.get.mockResolvedValue({ data: [] });
    render(<EventsClient initialRows={empty} />, { wrapper: FreshSwr });
    const pill = await screen.findByTestId("events-active-city");
    expect(pill.closest("[data-offer-city-slot]")).not.toBeNull();
  });

  it("no server rows → one client request, as before", async () => {
    render(<EventsClient initialRows={{ events: null, experiences: null }} />, { wrapper: FreshSwr });
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(1));
    expect(api.get.mock.calls[0][0]).toBe("/events");
  });

  it("a category picked after a seeded arrival fetches with it (the seed is used once)", async () => {
    render(<EventsClient initialRows={seeded} />, { wrapper: FreshSwr });
    // The one row holds «all», the date chips (when:*) and the categories.
    const chip = screen
      .getAllByTestId("chip-row")
      .flatMap((r) => [...r.querySelectorAll("button")])
      .find((b) => b.dataset.key !== "all" && !b.dataset.key.startsWith("when:"));
    expect(chip).toBeTruthy();
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(1)); // the quiet refresh
    fireEvent.click(chip);
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
    expect(api.get.mock.calls[1][0]).toBe("/events");
    expect(api.get.mock.calls[1][1].params.category).toBeTruthy();
  });

  // MEH-3626: the layout read both lists, so a switch shows the other tab's
  // rows on the tap's own tick and refreshes them quietly — still one request
  // per switch (MEH-3463), but no skeleton and no chip row that first drew
  // every chip and then dropped the empty ones (Sapir, staging 21/11).
  it("a switch shows the other tab's server rows at once, then refreshes them quietly (one request)", async () => {
    let resolveExp;
    const { container } = render(<EventsClient initialRows={seeded} />, { wrapper: FreshSwr });
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(1)); // the quiet refresh
    api.get.mockReturnValueOnce(new Promise((r) => { resolveExp = r; }));
    fireEvent.click(screen.getByTestId("to-experiences"));
    // Before the answer: the known rows, no skeleton.
    expect(screen.getByText("event exp-1")).toBeTruthy();
    expect(container.querySelector('[aria-busy="true"]')).toBeNull();
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
    expect(api.get.mock.calls[1][0]).toBe("/experiences");
    expect(api.get.mock.calls[1][1].params).toEqual({});
    resolveExp({ data: [row("exp-2", "2026-11-19", "סדנה")] });
    expect(await screen.findByText("event exp-2")).toBeTruthy();
    expect(api.get).toHaveBeenCalledTimes(2);
  });

  it("the chips after a switch are the new tab's own from the first frame — none drawn then dropped", async () => {
    render(<EventsClient initialRows={seeded} />, { wrapper: FreshSwr });
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(1));
    api.get.mockReturnValueOnce(new Promise(() => {})); // the refresh never lands
    fireEvent.click(screen.getByTestId("to-experiences"));
    // exp-1 is on 19/11 (tomorrow) only: no «today» / «weekend» chip, and
    // with one category no category chip either.
    const keys = screen.queryAllByTestId("chip-row").flatMap((r) => [...r.querySelectorAll("button")].map((b) => b.dataset.key));
    expect(keys).not.toContain("when:today");
    expect(keys).not.toContain("when:weekend");
  });

  it("with no server rows, a loading list draws no chip it may drop later", () => {
    api.get.mockReturnValue(new Promise(() => {})); // stays loading
    const { container } = render(<EventsClient initialRows={{ events: null, experiences: null }} />, { wrapper: FreshSwr });
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    const keys = screen.queryAllByTestId("chip-row").flatMap((r) => [...r.querySelectorAll("button")].map((b) => b.dataset.key));
    expect(keys.filter((k) => k !== "all")).toEqual([]);
  });
});
