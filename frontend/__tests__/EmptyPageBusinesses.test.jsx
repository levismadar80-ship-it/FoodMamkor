// @ts-check
/**
 * MEH-3080 follow-up (Sapir 23/12/2026): the empty hub pages offer businesses.
 * Cells: loading · 0 / 2 (no row, the button stays) · 3 · many (capped) · a
 * failed read; who qualifies; the cart's link when there are more than it
 * shows; «צפית לאחרונה» above the row, and that no
 * business is in both (29/12). Real he.json.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import { contractRow, uuidFor } from "./helpers/contract-row";
import { FreshSwr } from "./helpers/fresh-swr";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null, loading: false }) }));
vi.mock("@/i18n/navigation", async () => ({
  // A card prefetches on intent (useIntentPrefetch → useRouter).
  useRouter: () => ({ prefetch: () => {} }),
  Link: (await import("./helpers/plain-link")).PlainLink,
}));
vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ alt, src }) => <img alt={alt} src={src} />,
}));

import api from "@/lib/api";
import { GetProducerProducersProducerIdGetResponse as BusinessSchema } from "@/lib/generated/api.zod";
import EmptyPageBusinesses from "@/components/EmptyPageBusinesses";
import HubAlertHint from "@/components/HubAlertHint";
import { emptyPagePath, parseStripBusinesses, qualifyingBusinesses } from "@/lib/empty-page-businesses";
import { STORAGE_KEY } from "@/lib/recently-viewed";

const get = /** @type {import("vitest").Mock} */ (/** @type {unknown} */ (api.get));
const TODAY = "2026-12-23";
const biz = (n, extra = {}) => ({
  id: `b${n}`, name: `עסק ${n}`, slug: `esek-${n}`, city: "נחלים", images: ["https://x.test/a.jpg", "https://x.test/b.jpg"],
  availability_state: "accepting_orders", opening_date: null, ...extra,
});
const many = (n) => Array.from({ length: n }, (_, i) => biz(i + 1));
const show = (ui) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <FreshSwr>{ui}</FreshSwr>
    </NextIntlClientProvider>,
  );
/** What holds «לכל בתי העסק»: it decides where the button stands. */
const allButtonRow = () => screen.getByTestId("empty-page-foot");
const names = () => within(screen.getByTestId("empty-page-strip")).getAllByTestId("empty-page-strip-card").map((c) => c.textContent);

beforeEach(() => {
  // Only Date is frozen (MEH-4440); findBy* still waits on real timers.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${TODAY}T12:00:00+02:00`) });
  localStorage.clear();
  get.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("who qualifies", () => {
  it.each([[0, 0], [2, 0], [3, 3], [7, 7]])("%i open businesses → %i", (n, want) => {
    expect(qualifyingBusinesses(many(n), { today: TODAY })).toHaveLength(want);
  });

  it("leaves out vacation, a business that has not opened, and one already on the page", () => {
    const rows = [
      ...many(3), biz(4, { availability_state: "on_vacation" }), biz(5, { opening_date: "2026-12-24" }),
      biz(6, { opening_date: TODAY }), biz(7),
    ];
    expect(qualifyingBusinesses(rows, { today: TODAY, exclude: ["b7", null] }).map((p) => p.id)).toEqual(["b1", "b2", "b3", "b6"]);
  });

  it("drops a broken row and keeps only what a card needs", () => {
    const rows = parseStripBusinesses([{ ...biz(1), phone: "050" }, { id: "x" }, null, { ...biz(2), images: null }]);
    expect(rows.map((p) => p.id)).toEqual(["b1", "b2"]);
    expect(rows[0]).not.toHaveProperty("phone");
    expect(rows[0].images).toHaveLength(1);
    expect(parseStripBusinesses({ detail: "no" })).toEqual([]);
  });

  it("the server asks the same thing as the browser", () => {
    expect(emptyPagePath("visit")).toBe("/producers?on_site=true&limit=12");
  });
});

describe("the row and the button", () => {
  it("loading: frames hold the place, and the button is there", () => {
    get.mockReturnValue(new Promise(() => {}));
    show(<EmptyPageBusinesses kind="season" />);
    expect(screen.getByTestId("empty-page-strip-loading")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "לכל בתי העסק" })).toHaveAttribute("href", "/producers");
  });

  it.each([["none", []], ["two", many(2)]])("%s: no row, the button stays", async (_label, rows) => {
    get.mockResolvedValue({ data: rows });
    show(<EmptyPageBusinesses kind="season" />);
    await waitFor(() => expect(screen.queryByTestId("empty-page-strip-loading")).toBeNull());
    expect(screen.queryByTestId("empty-page-strip")).toBeNull();
    expect(screen.queryByText("עכשיו בעונה")).toBeNull();
    expect(screen.getByTestId("empty-page-all")).toBeInTheDocument();
  });

  it("a failed read: no row, the button stays", async () => {
    get.mockRejectedValue(new Error("down"));
    show(<EmptyPageBusinesses kind="visit" />);
    await waitFor(() => expect(screen.queryByTestId("empty-page-strip-loading")).toBeNull());
    expect(screen.queryByTestId("empty-page-strip")).toBeNull();
    // Under the text it follows, not alone in the middle of the page.
    expect(allButtonRow()).not.toHaveClass("justify-center");
    // The page's one main button is as wide as its text on a phone (docs/DESIGN.md «A button alone»).
    expect(screen.getByTestId("empty-page-all")).toHaveClass("w-full", "sm:w-auto");
  });

  it("three: all of them, with the heading and the note, and nothing repeated on each card (29/12)", async () => {
    get.mockResolvedValue({ data: many(3) });
    show(<EmptyPageBusinesses kind="visit" />);
    expect(await screen.findByRole("heading", { name: "בינתיים, מקומות לבקר בהם" })).toBeInTheDocument();
    await screen.findByTestId("empty-page-strip");
    expect(names()).toHaveLength(3);
    expect(names()).toEqual(["עסק 1נחלים", "עסק 2נחלים", "עסק 3נחלים"]);
    expect(screen.getByText("אפשר להגיע ולקנות. כדאי לבדוק שעות פתיחה מראש.")).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith("/producers", { params: { on_site: true, limit: 12 } });
  });

  it("many: one row only", async () => {
    get.mockResolvedValue({ data: many(9) });
    show(<EmptyPageBusinesses kind="season" />);
    await screen.findByTestId("empty-page-strip");
    expect(names()).toHaveLength(4);
  });

  it("after a short list: its own heading, without the businesses in the list", async () => {
    get.mockResolvedValue({ data: many(4) });
    show(<EmptyPageBusinesses kind="visit" more cols={3} exclude={["b1"]} />);
    await screen.findByTestId("empty-page-strip");
    expect(screen.getByRole("heading", { name: "עוד מקומות לבקר בהם" })).toBeInTheDocument();
    expect(names().join()).not.toContain("עסק 1");
  });

  it("rows from the server are there on the first render", () => {
    get.mockReturnValue(new Promise(() => {}));
    show(<EmptyPageBusinesses kind="season" initial={parseStripBusinesses(many(3))} />);
    expect(names()).toHaveLength(3);
  });

  it("cart: the button opens the rest only when there are more than the row shows", async () => {
    get.mockResolvedValue({ data: many(4) });
    show(<EmptyPageBusinesses kind="order" cols={3} />);
    await screen.findByTestId("empty-page-strip");
    expect(screen.getByRole("link", { name: "לכל בתי העסק שמקבלים הזמנות באתר" })).toHaveAttribute("href", "/producers?site_orders=true");
  });

  it("cart: exactly three → the button goes to every business", async () => {
    get.mockResolvedValue({ data: many(3) });
    show(<EmptyPageBusinesses kind="order" cols={3} />);
    await screen.findByTestId("empty-page-strip");
    expect(screen.getByRole("link", { name: "לכל בתי העסק" })).toHaveAttribute("href", "/producers");
  });
});

describe("«צפית לאחרונה» above the row (`recent`)", () => {
  const full = (/** @type {number} */ n) => biz(n, { id: uuidFor(`b${n}`) });
  const view = (/** @type {number[]} */ ...ns) =>
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ns.map((n) => ({ id: full(n).id, viewedAt: Date.now() }))));
  /** The list answers with `order`; one business answers by its id. */
  const serve = (/** @type {number[]} */ order) =>
    get.mockImplementation(async (url) => ({
      data: url === "/producers"
        ? order.map(full)
        : contractRow(BusinessSchema, [1, 2, 3, 4, 5, 6].map(full).find((p) => url.endsWith(p.id))),
    }));
  const cart = <EmptyPageBusinesses kind="order" recent cols={3} />;
  const recent = () => screen.queryAllByTestId("recent-strip-card").map((c) => c.getAttribute("href"));
  const row = () => screen.queryAllByTestId("empty-page-strip-card").map((c) => c.getAttribute("href"));
  const slugs = (/** @type {number[]} */ ...ns) => ns.map((n) => `/esek-${n}`);
  const reads = () => get.mock.calls.map(([url]) => url).filter((url) => url !== "/producers");

  it("not asked for: not there, whatever was viewed", async () => {
    view(4, 5, 6);
    serve([1, 2, 3]);
    show(<EmptyPageBusinesses kind="order" cols={3} />);
    await screen.findByTestId("empty-page-strip");
    expect(screen.queryByText("צפית לאחרונה")).toBeNull();
  });

  it("two views: nothing, and nothing is fetched for them", async () => {
    view(4, 5);
    serve([1, 2, 3]);
    show(cart);
    await screen.findByTestId("empty-page-strip");
    expect(screen.queryByText("צפית לאחרונה")).toBeNull();
    expect(reads()).toEqual([]);
  });

  it("the same three businesses: one row of them, not two (Sapir 29/12)", async () => {
    view(1, 2, 3);
    serve([1, 2, 3]);
    show(<EmptyPageBusinesses kind="order" recent cols={3} initial={parseStripBusinesses([1, 2, 3].map(full))} />);
    await screen.findByTestId("empty-page-strip");
    expect(row()).toEqual(slugs(1, 2, 3));
    expect(screen.queryByText("צפית לאחרונה")).toBeNull();
    expect(reads()).toEqual([]);
  });

  it("two of five are in the row below: the other three are shown", async () => {
    view(1, 4, 2, 5, 6);
    serve([1, 2, 3]);
    show(cart);
    await waitFor(() => expect(recent()).toEqual(slugs(4, 5, 6)));
    expect(row()).toEqual(slugs(1, 2, 3));
  });

  it("two of four are in the row below: two left, no row", async () => {
    view(1, 4, 2, 5);
    serve([1, 2, 3]);
    show(cart);
    await screen.findByTestId("empty-page-strip");
    await waitFor(() => expect(screen.queryByText("צפית לאחרונה")).toBeNull());
  });

  it("a business past the three cards of the row stays in «צפית לאחרונה»", async () => {
    view(4, 5, 6);
    serve([1, 2, 3, 4]);
    show(cart);
    await waitFor(() => expect(recent()).toEqual(slugs(4, 5, 6)));
  });

  it("no row below: every recent one is shown", async () => {
    view(1, 2, 3);
    serve([1, 2]);
    show(cart);
    await waitFor(() => expect(recent()).toEqual(slugs(1, 2, 3)));
    expect(row()).toEqual([]);
    // In the middle, as under the other row (30/12).
    expect(allButtonRow()).toHaveClass("justify-center");
  });

  it("three views, all gone from the site: the row leaves", async () => {
    view(4, 5, 6);
    get.mockImplementation((url) => (url === "/producers" ? Promise.resolve({ data: [] }) : Promise.reject({ response: { status: 404 } })));
    show(cart);
    expect(screen.getByTestId("recent-strip-loading")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("צפית לאחרונה")).toBeNull());
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null")).toEqual([]);
    expect(allButtonRow()).not.toHaveClass("justify-center");
  });
});

describe("HubAlertHint", () => {
  it("keeps its button by default and gives it up where the page has its own", () => {
    const { rerender } = show(<HubAlertHint kind="group_buys" />);
    expect(screen.getByRole("link", { name: "לכל בתי העסק" })).toBeInTheDocument();
    rerender(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <HubAlertHint kind="group_buys" cta={false} />
      </NextIntlClientProvider>,
    );
    expect(screen.queryByRole("link")).toBeNull();
  });
});
