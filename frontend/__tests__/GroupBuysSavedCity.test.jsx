/**
 * MEH-3736 → MEH-3857 — /group-buys and the city the user saved on the site
 * (lib/use-user-city.js). Since MEH-3857 (Sapir, 25/11) the saved city is
 * OFFERED as the one option of the empty city field when it is focused; it is
 * no longer filled in after the load, which changed the field and the status
 * chips a moment after the first paint (staging, iPhone, 25/11).
 * Only an explicit submit applies the city; it never moves a saved city (with
 * none saved, the city window remembers the first pick, MEH-3080).
 * The real CitySearch is rendered: the suggestion is its behaviour.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { withTopBar } from "./helpers/top-bar";
import GroupBuysClient from "@/app/[locale]/group-buys/GroupBuysClient";
import api from "@/lib/api";
import { useHeaderDiscoveryToolbar } from "@/lib/mobile-discovery-toolbar";
import { FreshSwr } from "./helpers/fresh-swr";
import Pressable from "@/components/ui/Pressable";

const show = withTopBar("/group-buys", FreshSwr);

// The list ends with «פתחו קבוצת רכישה» (HostAddCta), which reads the session.
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null, loading: false }) }));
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
const ALL = { open: 3, funded: 1, fulfilled: 0 };
const listCalls = () => api.get.mock.calls.filter(([url, cfg]) => url === "/group-buys" && cfg?.params?.status);
const cityAsked = () => api.get.mock.calls.some(([, cfg]) => cfg?.params?.city);
// MEH-3080 (Sapir 15/12): one city control. The typed field lives only in the
// location dialog that the city row (and the phone top bar) opens; the
// «סינון» panel has no city field.
const field = () => {
  if (!screen.queryByRole("dialog")) fireEvent.click(screen.getByTestId("header-bar-location"));
  return within(screen.getByRole("dialog")).getByRole("combobox");
};
const options = () => screen.queryAllByRole("option");
const settle = () => new Promise((r) => setTimeout(r, 20));

function mockApi() {
  api.get.mockImplementation((url, cfg) => {
    if (url === "/cities") return Promise.resolve({ data: [] });
    if (url === "/group-buys/counts") {
      return Promise.resolve({ data: cfg?.params?.city ? { open: 1, funded: 1, fulfilled: 0 } : ALL });
    }
    return Promise.resolve({ data: [GB] });
  });
}

function TestHeader() {
  const toolbar = useHeaderDiscoveryToolbar("/group-buys");
  return toolbar?.onOpen && (
    <Pressable aria-label="filters.button" aria-expanded={toolbar.open}
      onClick={(event) => { event.currentTarget.focus(); toolbar.onOpen(); }}>
      {toolbar.count}
    </Pressable>
  );
}

beforeEach(() => {
  api.get.mockReset();
  localStorage.clear();
  mockApi();
});

describe("/group-buys offers the saved city, never fills it in (MEH-3857)", () => {
  // Sapir 28/12: the button keeps «בחרו עיר»; the city waits in the window.
  it("the city button does not name a saved city, and nothing is asked for it", async () => {
    localStorage.setItem("user_city", "זכרון יעקב");
    show(<><TestHeader /><GroupBuysClient initialItems={[GB]} initialCounts={ALL} /></>);
    await waitFor(() => expect(listCalls()).toHaveLength(1));
    await settle();
    expect(screen.getByTestId("header-bar-location")).toHaveTextContent("home.location.choose_locality");
    expect(screen.getByTestId("header-bar-location")).not.toHaveTextContent("זכרון יעקב");
    expect(cityAsked()).toBe(false);
  });

  it("the window it opens offers the saved city, and one press filters the list", async () => {
    localStorage.setItem("user_city", "זכרון יעקב");
    show(<><TestHeader /><GroupBuysClient initialItems={[GB]} initialCounts={ALL} /></>);
    await settle();
    fireEvent.click(screen.getByTestId("header-bar-location"));
    expect(cityAsked()).toBe(false);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "modals.location.use_saved_city" }));
    await waitFor(() =>
      expect(listCalls().some(([, cfg]) => cfg.params.city === "זכרון יעקב")).toBe(true),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(field().value).toBe("זכרון יעקב");
  });

  it("no saved city: focusing the empty field offers nothing", async () => {
    show(<><TestHeader /><GroupBuysClient initialItems={[GB]} initialCounts={ALL} /></>);
    await settle();
    fireEvent.focus(field());
    expect(options()).toHaveLength(0);
    expect(cityAsked()).toBe(false);
  });

  it("does not query for typing; Enter commits the exact selected suggestion", async () => {
    localStorage.setItem("user_city", "זכרון יעקב");
    show(<><TestHeader /><GroupBuysClient initialItems={[GB]} initialCounts={ALL} /></>);
    await settle();
    fireEvent.click(screen.getByTestId("header-bar-location"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "modals.location.use_saved_city" }));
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
    show(<><TestHeader /><GroupBuysClient initialItems={[GB]} initialCounts={ALL} /></>);
    await settle();
    fireEvent.change(field(), { target: { value: offList } });
    fireEvent.keyDown(field(), { key: "Enter" });
    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith("/group-buys", { params: { status: "open", city: offList } }),
    );
    await waitFor(() => expect(screen.queryAllByText(GB.title)).toHaveLength(0));

    api.get.mockClear();
    field();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "modals.location.clear_location" }));
    await waitFor(() => expect(api.get).toHaveBeenCalledWith("/group-buys/counts", { params: {} }));
    expect((await screen.findAllByText(GB.title)).length).toBeGreaterThan(0);
    expect(api.get.mock.calls.some(([, cfg]) => cfg?.params?.city === offList)).toBe(false);
  });

  it("the status is on the row at every width, so the header gets no «סינון»; the city still gets a tag", async () => {
    show(<><TestHeader /><GroupBuysClient initialItems={[GB]} initialCounts={ALL} /></>);
    await settle();
    expect(screen.queryByRole("button", { name: "filters.button" })).toBeNull();
    expect(screen.getByTestId("group-buys-desktop-status").parentElement).toHaveClass("max-md:sticky");
    expect(screen.queryByTestId("group-buys-applied-scope")).not.toBeInTheDocument();

    // The city comes from the one city control (the location dialog).
    fireEvent.change(field(), { target: { value: "חיפ" } });
    fireEvent.keyDown(field(), { key: "Enter" });
    await waitFor(() => expect(screen.getByTestId("group-buys-applied-scope")).toHaveTextContent("חיפה"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("only open groups: one status is no choice, so there is no row (MEH-4821)", async () => {
    const onlyOpen = { open: 3, funded: 0, fulfilled: 0 };
    const base = api.get.getMockImplementation();
    api.get.mockImplementation((url, cfg) => (url === "/group-buys/counts" ? Promise.resolve({ data: onlyOpen }) : base(url, cfg)));
    show(<GroupBuysClient initialItems={[GB]} initialCounts={onlyOpen} />);
    await settle();
    expect(screen.getAllByText(GB.title).length).toBeGreaterThan(0);
    expect(screen.queryByTestId("group-buys-desktop-status")).toBeNull();
  });

  it("no open group: from another status there is a way back to «open»", async () => {
    show(<GroupBuysClient initialItems={[]} initialCounts={{ open: 0, funded: 2, fulfilled: 1 }} />);
    const row = within(screen.getByTestId("group-buys-desktop-status"));
    fireEvent.click(row.getByRole("button", { name: /funded|ליעד/ }));
    await settle();
    expect(row.getByRole("button", { name: /status_open|פתוחות/ })).toBeVisible();
  });

  it("an older all-cities answer landing last does not replace the city's list", async () => {
    let releaseAll;
    api.get.mockImplementation((url, cfg) => {
      if (url === "/cities") return Promise.resolve({ data: [] });
      if (url === "/group-buys/counts") {
        return Promise.resolve({ data: cfg?.params?.city ? { open: 1, funded: 1, fulfilled: 0 } : ALL });
      }
      if (cfg?.params?.city) return Promise.resolve({ data: [{ ...GB, id: "gb-city" }] });
      return new Promise((r) => {
        releaseAll = () => r({ data: [{ ...GB, id: "gb-all" }] });
      });
    });
    show(<><TestHeader /><GroupBuysClient initialItems={[GB]} initialCounts={ALL} /></>);
    await waitFor(() => expect(typeof releaseAll).toBe("function"));
    fireEvent.change(field(), { target: { value: "זכרון יעקב" } });
    fireEvent.keyDown(field(), { key: "Enter" });
    await waitFor(() => expect(screen.getByTestId("group-buy-card").getAttribute("href")).toContain("gb-city"));
    releaseAll();
    await settle();
    expect(screen.getByTestId("group-buy-card").getAttribute("href")).toContain("gb-city");
  });
});
