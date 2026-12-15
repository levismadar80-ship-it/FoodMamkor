/**
 * MEH-3736 → MEH-3857 — /group-buys and the city the user saved on the site
 * (lib/use-user-city.js). Since MEH-3857 (Sapir, 25/11) the saved city is
 * OFFERED as the one option of the empty city field when it is focused; it is
 * no longer filled in after the load, which changed the field and the status
 * chips a moment after the first paint (staging, iPhone, 25/11).
 * Only an explicit submit applies the city; it never writes the saved city.
 * The real CitySearch is rendered: the suggestion is its behaviour.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import GroupBuysClient from "@/app/[locale]/group-buys/GroupBuysClient";
import api from "@/lib/api";
import { useHeaderDiscoveryToolbar } from "@/lib/mobile-discovery-toolbar";
import { FreshSwr } from "./helpers/fresh-swr";

vi.mock("next-intl", () => ({
  useTranslations: (ns) => (key) => (ns ? `${ns}.${key}` : key),
  useLocale: () => "he",
}));
vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock("next/image", () => ({ default: (props) => <img alt="" {...props} /> }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));

const GB = {
  id: "gb-1",
  producer_id: "p-1",
  producer_name: "מאפיית רוח השדה",
  producer_image_url: null,
  title: "שק קמח כוסמין",
  product_name: "קמח כוסמין",
  status: "open",
  deadline: "2099-01-01T00:00:00Z",
  city: "זכרון יעקב",
  fulfillment_note: null,
  min_participants: 5,
  max_participants: 20,
  commits_count: 2,
  price_per_unit_regular: "18.00",
  price_per_unit_group: "13.00",
  user_committed: false,
  user_commit: null,
};
const ALL = { open: 3, funded: 0, fulfilled: 0 };
const listCalls = () => api.get.mock.calls.filter(([url, cfg]) => url === "/group-buys" && cfg?.params?.status);
const cityAsked = () => api.get.mock.calls.some(([, cfg]) => cfg?.params?.city);
// MEH-3080: the desktop field is gone (the city row opens the location dialog);
// the typed field these tests cover is the one in the «סינון» panel.
const field = () => {
  if (!screen.queryByRole("dialog")) fireEvent.click(screen.getByRole("button", { name: "filters.button" }));
  return within(screen.getByRole("dialog")).getByRole("combobox");
};
const options = () => screen.queryAllByRole("option");
const settle = () => new Promise((r) => setTimeout(r, 20));

function mockApi() {
  api.get.mockImplementation((url, cfg) => {
    if (url === "/cities") return Promise.resolve({ data: [] });
    if (url === "/group-buys/counts") {
      return Promise.resolve({ data: cfg?.params?.city ? { open: 1, funded: 0, fulfilled: 0 } : ALL });
    }
    return Promise.resolve({ data: [GB] });
  });
}

function TestHeader() {
  const toolbar = useHeaderDiscoveryToolbar("/group-buys");
  return toolbar && (
    <button aria-label={toolbar.filterLabel} aria-expanded={toolbar.open}
      onClick={(event) => { event.currentTarget.focus(); toolbar.onOpen(); }}>
      {toolbar.count}
    </button>
  );
}

beforeEach(() => {
  api.get.mockReset();
  localStorage.clear();
  mockApi();
});
afterEach(cleanup);

describe("/group-buys offers the saved city, never fills it in (MEH-3857)", () => {
  it("a saved city leaves the field empty after the load and asks for no city", async () => {
    localStorage.setItem("user_city", "זכרון יעקב");
    render(<><TestHeader /><GroupBuysClient initialItems={[GB]} initialCounts={ALL} /></>, { wrapper: FreshSwr });
    await waitFor(() => expect(listCalls()).toHaveLength(1));
    await settle();
    expect(field().value).toBe("");
    expect(cityAsked()).toBe(false);
  });

  it("focusing the empty field offers the saved city as its only option", async () => {
    localStorage.setItem("user_city", "זכרון יעקב");
    render(<><TestHeader /><GroupBuysClient initialItems={[GB]} initialCounts={ALL} /></>, { wrapper: FreshSwr });
    await settle();
    fireEvent.focus(field());
    expect(options().map((o) => o.textContent)).toEqual(["זכרון יעקב"]);
  });

  it("picking the offered city filters the list by it", async () => {
    localStorage.setItem("user_city", "זכרון יעקב");
    render(<><TestHeader /><GroupBuysClient initialItems={[GB]} initialCounts={ALL} /></>, { wrapper: FreshSwr });
    await settle();
    fireEvent.focus(field());
    fireEvent.mouseDown(options()[0]);
    expect(field().value).toBe("זכרון יעקב");
    await waitFor(() =>
      expect(listCalls().some(([, cfg]) => cfg.params.city === "זכרון יעקב")).toBe(true),
    );
  });

  it("no saved city: focusing the empty field offers nothing", async () => {
    render(<><TestHeader /><GroupBuysClient initialItems={[GB]} initialCounts={ALL} /></>, { wrapper: FreshSwr });
    await settle();
    fireEvent.focus(field());
    expect(options()).toHaveLength(0);
    expect(cityAsked()).toBe(false);
  });

  it("does not query for typing; Enter commits the exact selected suggestion", async () => {
    localStorage.setItem("user_city", "זכרון יעקב");
    render(<><TestHeader /><GroupBuysClient initialItems={[GB]} initialCounts={ALL} /></>, { wrapper: FreshSwr });
    await settle();
    api.get.mockClear();
    fireEvent.change(field(), { target: { value: "חיפ" } });
    await settle();
    expect(api.get.mock.calls.filter(([url]) => url.startsWith("/group-buys"))).toEqual([]);
    expect(options()[0]).toHaveTextContent("חיפה");

    fireEvent.keyDown(field(), { key: "Enter" });
    await waitFor(() =>
      expect(listCalls()).toEqual([["/group-buys", { params: { status: "open", city: "חיפה" } }]]),
    );
    expect(api.get).toHaveBeenCalledWith("/group-buys/counts", { params: { city: "חיפה" } });
    expect(localStorage.getItem("user_city")).toBe("זכרון יעקב");
  });

  // MEH-4467 (staging): the list is a keyed read, so clearing the city goes
  // back to the unscoped key and its rows (the server's first list), with no
  // second request for them; the counts are still asked again unscoped.
  it("uses an explicitly submitted off-list value; clearing it shows the unscoped list and re-fetches the counts", async () => {
    const offList = "שם לא ברשימת היישובים";
    const base = api.get.getMockImplementation();
    api.get.mockImplementation((url, cfg) =>
      url === "/group-buys" && cfg?.params?.city === offList ? Promise.resolve({ data: [] }) : base(url, cfg),
    );
    render(<><TestHeader /><GroupBuysClient initialItems={[GB]} initialCounts={ALL} /></>, { wrapper: FreshSwr });
    await settle();
    fireEvent.change(field(), { target: { value: offList } });
    fireEvent.keyDown(field(), { key: "Enter" });
    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith("/group-buys", { params: { status: "open", city: offList } }),
    );
    await waitFor(() => expect(screen.queryAllByText(GB.title)).toHaveLength(0));

    api.get.mockClear();
    field();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "search.city_search.clear_aria" }));
    await waitFor(() => expect(api.get).toHaveBeenCalledWith("/group-buys/counts", { params: {} }));
    expect((await screen.findAllByText(GB.title)).length).toBeGreaterThan(0);
    expect(api.get.mock.calls.some(([, cfg]) => cfg?.params?.city === offList)).toBe(false);
    expect(field()).toHaveValue("");
  });

  it("registers one named mobile action with live count and returns focus when the sheet closes", async () => {
    render(<><TestHeader /><GroupBuysClient initialItems={[GB]} initialCounts={ALL} /></>);
    await settle();
    const opener = screen.getByRole("button", { name: "filters.button" });
    expect(opener).toHaveTextContent("0");
    expect(screen.queryByTestId("group-buys-applied-scope")).not.toBeInTheDocument();
    expect(document.querySelector("#group-buys-city-mobile")).not.toBeInTheDocument();

    fireEvent.click(opener);
    const sheet = screen.getByRole("dialog");
    const input = within(sheet).getByRole("combobox");
    fireEvent.change(input, { target: { value: "חיפ" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(opener).toHaveTextContent("1"));
    expect(screen.getByTestId("group-buys-applied-scope")).toHaveTextContent("חיפה");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it("an older all-cities answer landing last does not replace the city's list", async () => {
    let releaseAll;
    api.get.mockImplementation((url, cfg) => {
      if (url === "/cities") return Promise.resolve({ data: [] });
      if (url === "/group-buys/counts") {
        return Promise.resolve({ data: cfg?.params?.city ? { open: 1, funded: 0, fulfilled: 0 } : ALL });
      }
      if (cfg?.params?.city) return Promise.resolve({ data: [{ ...GB, id: "gb-city" }] });
      return new Promise((r) => {
        releaseAll = () => r({ data: [{ ...GB, id: "gb-all" }] });
      });
    });
    render(<><TestHeader /><GroupBuysClient initialItems={[GB]} initialCounts={ALL} /></>, { wrapper: FreshSwr });
    await waitFor(() => expect(typeof releaseAll).toBe("function"));
    fireEvent.change(field(), { target: { value: "זכרון יעקב" } });
    fireEvent.keyDown(field(), { key: "Enter" });
    await waitFor(() => expect(screen.getByTestId("group-buy-card").getAttribute("href")).toContain("gb-city"));
    releaseAll();
    await settle();
    expect(screen.getByTestId("group-buy-card").getAttribute("href")).toContain("gb-city");
  });
});
