/** Events, experiences, group buys and bags in the general search (Sapir 22/12). */
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";
import { renderHe } from "./helpers/render-with-he";
import he from "../messages/he.json";
import api from "@/lib/api";
import HeroSearch from "@/components/HeroSearch";
import SearchOfferRow, { offersOf } from "@/components/SearchOffers";

const push = vi.fn();
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push, prefetch: vi.fn() }),
  // eslint-disable-next-line design-system/no-html-anchor -- test stand-in for next-intl's Link
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
const words = he.search.offers;
const kinds = he.home.whats_on.type;
const OFFERS = [
  { kind: "event", id: "e1", title: "שוק איכרים", producer_name: "שוק הנמל", city: "חיפה", date: "2026-12-30" },
  { kind: "experience", id: "x1", title: "סדנת לחם", producer_name: "מאפייה", city: "עכו", date: null },
  { kind: "group_buy", id: "g1", title: "קמח", producer_name: "טחנה", city: null, date: null },
  { kind: "rescue", id: "r1", title: null, producer_name: "מאפייה", city: "עכו", date: null },
];
beforeEach(() => { push.mockClear(); localStorage.clear(); });

it("0: draws nothing; an unknown kind or an older server's answer is ignored", () => {
  expect(offersOf({ offers: [{ kind: "recipe", id: "1" }] })).toEqual([]);
  expect(offersOf({ producers: [] })).toEqual([]);
  renderHe(<SearchOfferRow offers={[]} />);
  expect(screen.queryByTestId("search-offer-row")).toBeNull();
});

it("many: every kind links to its own page, and a bag with no name is called a bag once", () => {
  renderHe(<SearchOfferRow offers={OFFERS} />);
  const links = screen.getAllByRole("link");
  expect(links.map((a) => a.getAttribute("href"))).toEqual(["/events/e1", "/experiences/x1", "/group-buys/g1", "/rescue/r1"]);
  expect(links[0]).toHaveTextContent(`${kinds.event} · שוק הנמל · חיפה · 30 בדצמבר`);
  expect(within(links[3]).getAllByText(new RegExp(kinds.rescue))).toHaveLength(1);
});

it("the dropdown offers them, the keyboard reaches them, and a lone event is not «no results»", async () => {
  api.get.mockImplementation(async (path) => ({
    data: path === "/search" ? { producers: [], products: [], categories: [], cities: [], offers: [OFFERS[0]] } : [],
  }));
  renderHe(<SWRConfig value={{ provider: () => new Map() }}><HeroSearch placeholder="חיפוש" srLabel="חיפוש" /></SWRConfig>);
  const input = screen.getByRole("combobox");
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: "שוק" } });
  const group = await screen.findByRole("group", { name: words.heading });
  expect(within(group).getAllByRole("option")).toHaveLength(1);
  // The server sends offers only to a client that says it draws them.
  expect(api.get.mock.calls.find(([path]) => path === "/search")[1].params).toMatchObject({ q: "שוק", offers: true });
  expect(screen.queryByText(new RegExp(he.search.hero.no_results_for))).toBeNull();
  fireEvent.keyDown(input, { key: "ArrowDown" }); // the «search for …» row
  fireEvent.keyDown(input, { key: "ArrowDown" });
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(push).toHaveBeenCalledWith("/events/e1"));
});

it("columns follow the count: one takes the row, two share it, more use the usual grid", () => {
  const listClass = (n) => {
    const { unmount } = renderHe(<SearchOfferRow offers={OFFERS.slice(0, n)} />);
    const cls = screen.getByRole("list").className;
    unmount();
    return cls;
  };
  expect(listClass(1)).not.toContain("grid-cols");
  expect(listClass(2)).toContain("sm:grid-cols-2");
  expect(listClass(2)).not.toContain("lg:grid-cols-3");
  expect(listClass(3)).toContain("lg:grid-cols-3");
});
