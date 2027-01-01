/**
 * The public group page and its business (MEH-2453, MEH-2615, MEH-2651).
 *
 * The page fetches the public GET /producers/{id} once per group and validates
 * the subset it uses with Zod (rule 19): the map in «איסוף ומשלוח» pins the
 * business. It shows no «בדיקת משלוח לפי עיר» (Sapir 22/12): that box answers
 * from the business's regular delivery areas, not from this group, so it could
 * say «yes» on a pickup-only group. The group's own notes say how to receive it.
 *
 * Cells: producer fetch ok / fails / returns a malformed body × group with
 * pickup / delivery / both / the old single note / no note.
 */
import { contractRow, uuidFor } from "./helpers/contract-row";
import { GetProducerProducersProducerIdGetResponse } from "@/lib/generated/api.zod";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import GroupBuyDetailClient from "@/app/[locale]/group-buys/[id]/GroupBuyDetailClient";

// MEH-2544: the page's business row is OwnerRow, which links via @/i18n/navigation.
vi.mock("@/i18n/navigation", () => ({
  // MEH-4088: Breadcrumb prefetches on intent (useIntentPrefetch → useRouter).
  useRouter: () => ({ prefetch: () => {}, push: () => {}, replace: () => {} }),
  Link: ({ children, href, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
const captureMessage = vi.fn();
// MEH-4277: app code reports through the lazy wrapper, not the SDK.
vi.mock("@/lib/sentry-capture", () => ({ captureMessage: (...a) => captureMessage(...a) }));
vi.mock("@/lib/auth-context", () => {
  // MEH-4182: ReportButton reads useOptionalAuth.
  const mod = (() => ({ useAuth: () => ({ user: null, loading: false }) }))();
  return { ...mod, useOptionalAuth: mod.useOptionalAuth ?? mod.useAuth };
});
vi.mock("next-intl", () => ({
  useLocale: () => "he",
  useTranslations: (ns) => (key, vals) =>
    vals ? `${ns}.${key}:${JSON.stringify(vals)}` : `${ns}.${key}`,
}));
vi.mock("next/link", () => ({
  default: ({ children, href, ...props }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
// MEH-3597: the map is next/dynamic (leaflet); a stub marks where it is.
vi.mock("next/dynamic", () => ({ default: () => () => <div data-testid="mini-map" /> }));
vi.mock("@/lib/use-user-city", () => ({
  readUserCity: () => null,
  useUserCity: () => ({}),
  useUserCityInRender: () => null,
}));

const GB = {
  id: "gb-1",
  producer_id: "p-1",
  producer_name: "מאפיית שקד",
  title: "מארז לחמים",
  status: "open",
  deadline: "2099-01-01T00:00:00Z",
  min_participants: 5,
  max_participants: null,
  commits_count: 1,
  price_per_unit_regular: "100.00",
  price_per_unit_group: "80.00",
  fulfillment_note: "איסוף מחדרה ביום שישי",
  user_committed: false,
  user_commit: null,
};

// MEH-1748: the page parses the whole ProducerDetailOut (generated), so the
// body is a contract-valid row with only the delivery fields set here.
const producer = (over = {}) =>
  contractRow(GetProducerProducersProducerIdGetResponse, {
    id: uuidFor("p-1"),
    name: "מאפיית שקד",
    lat: 32.43,
    lng: 34.92,
    offers_delivery: true,
    delivery_nationwide: false,
    delivery_excluded_cities: [],
    delivery_areas: [{ id: uuidFor("a1"), city: "חדרה", min_order: 100, delivery_day: "שישי" }],
    ...over,
  });

const fixture = { producer: null, producerError: null };
const defaultGet = (url) => {
  if (url === "/group-buys/gb-1") return Promise.resolve({ data: { ...GB, ...fixture.gb } });
  if (url === "/producers/p-1") {
    return fixture.producerError
      ? Promise.reject(fixture.producerError)
      : Promise.resolve({ data: fixture.producer });
  }
  return Promise.reject(new Error(`unexpected GET ${url}`));
};
const get = vi.fn(defaultGet);
vi.mock("@/lib/api", () => ({ default: { get: (...a) => get(...a), post: vi.fn(), delete: vi.fn() } }));

const by = (name) => `group_buys.detail.by_producer:${JSON.stringify({ name })}`;

async function renderPage() {
  render(<GroupBuyDetailClient id="gb-1" />);
  // MEH-2857: the title is also the breadcrumb's last crumb — wait on the heading.
  await screen.findByRole("heading", { level: 1, name: GB.title });
}

beforeEach(() => {
  get.mockClear();
  get.mockImplementation(defaultGet);
  captureMessage.mockReset();
  fixture.producer = producer();
  fixture.producerError = null;
  fixture.gb = {};
});

// MEH-4467: the business reads the note beside the pickup code, so a group with
// delivery alone, which has no code list, asks for none.
describe("the note to the business", () => {
  it.each([
    [{}, true],
    [{ fulfillment_note: null, pickup_note: "חדרה", delivery_note: "עד הבית" }, true],
    [{ fulfillment_note: null, pickup_note: null, delivery_note: "עד הבית" }, false],
  ])("group %j: asked %s", async (gb, asked) => {
    fixture.gb = gb;
    await renderPage();
    expect(Boolean(screen.queryByTestId("group-buy-note"))).toBe(asked);
    expect(Boolean(screen.queryByTestId("group-buy-note-notice"))).toBe(asked);
  });
});

// #8046 (CLS 0.113 at 1280): the server reads the business with the group, so
// the map is in the first frame and nothing under it moves after load.
describe("the business read on the server", () => {
  it("draws the map in the first render and reads the business no second time", () => {
    render(<GroupBuyDetailClient id="gb-1" initialGroupBuy={GB} initialProducer={producer()} />);
    expect(screen.getByTestId("mini-map")).toBeTruthy();
    expect(get).not.toHaveBeenCalledWith("/producers/p-1");
  });

  it("a server body that fails validation falls back to the page's own read", async () => {
    render(<GroupBuyDetailClient id="gb-1" initialGroupBuy={GB} initialProducer={producer({ delivery_areas: "חדרה" })} />);
    expect(screen.queryByTestId("mini-map")).toBeNull();
    await waitFor(() => expect(get).toHaveBeenCalledWith("/producers/p-1"));
    expect(await screen.findByTestId("mini-map")).toBeTruthy();
  });
});

// The «מאת {name}» link itself is MEH-2472's (GroupBuyFields.test.jsx); these
// cover the business fetch that feeds the map.
describe("the business fetch", () => {
  it("a failed fetch leaves no map (and the page still renders)", async () => {
    fixture.producerError = { response: { status: 404 } };
    await renderPage();
    await waitFor(() => expect(get).toHaveBeenCalledWith("/producers/p-1"));
    expect(screen.queryByTestId("mini-map")).toBeNull();
  });

  it("a body that fails validation leaves no map", async () => {
    fixture.producer = producer({ delivery_areas: "חדרה" });
    await renderPage();
    await waitFor(() => expect(get).toHaveBeenCalledWith("/producers/p-1"));
    expect(screen.queryByTestId("mini-map")).toBeNull();
  });

  // MEH-2491: ...and says so, rather than hiding the map in silence.
  it("a body that fails validation is reported as a warning", async () => {
    fixture.producer = producer({ delivery_areas: "חדרה" });
    await renderPage();
    await waitFor(() => expect(captureMessage).toHaveBeenCalledTimes(1));
    expect(captureMessage.mock.calls[0][1].level).toBe("warning");
  });

  it("a valid body reports nothing", async () => {
    await renderPage();
    await waitFor(() => expect(get).toHaveBeenCalledWith("/producers/p-1"));
    expect(captureMessage).not.toHaveBeenCalled();
  });

  it("fetches nothing when the group carries no producer id", async () => {
    fixture.gb = { producer_id: null };
    await renderPage();
    expect(get.mock.calls.filter(([u]) => u.startsWith("/producers/"))).toHaveLength(0);
  });
});

describe("moving to another group", () => {
  it("drops the previous business before the next one loads", async () => {
    const { rerender, container } = render(<GroupBuyDetailClient id="gb-1" />);
    // Control: the first business's map is on screen.
    await screen.findByTestId("mini-map");
    // MEH-3023: record every DOM state, not only the one the final assertion
    // happens to read. The old code committed gb-2 beside p-1's map for
    // one frame and cleared it in an effect; findByText could land on that
    // frame or the next, so the end-state check alone was flaky.
    const overlaps = [];
    const observer = new MutationObserver(() => {
      if (container.textContent.includes("רפת הגליל") && container.querySelector('[data-testid="mini-map"]')) {
        overlaps.push(true);
      }
    });
    observer.observe(container, { childList: true, subtree: true, characterData: true });
    // The second group belongs to another business whose fetch never settles.
    get.mockImplementation((url) => {
      if (url === "/group-buys/gb-2") {
        return Promise.resolve({ data: { ...GB, id: "gb-2", producer_id: "p-2", producer_name: "רפת הגליל" } });
      }
      if (url === "/producers/p-2") return new Promise(() => {});
      return Promise.reject(new Error(`unexpected GET ${url}`));
    });
    rerender(<GroupBuyDetailClient id="gb-2" />);
    await screen.findByText(by("רפת הגליל"));
    await act(async () => {});
    observer.disconnect();
    expect(overlaps).toHaveLength(0);
    expect(screen.queryByTestId("mini-map")).toBeNull();
  });
});

// Sapir 22/12: the city lives in one control on the lists, and this box could
// answer «yes» for a group that is pickup only.
describe("no «בדיקת משלוח לפי עיר» on the group page", () => {
  it.each([
    ["pickup only", { fulfillment_note: null, pickup_note: "מהמשק ביום שישי", delivery_note: null }],
    ["delivery only", { fulfillment_note: null, pickup_note: null, delivery_note: "לבנימינה ביום ראשון" }],
    ["both", { fulfillment_note: null, pickup_note: "מהמשק ביום שישי", delivery_note: "לבנימינה ביום ראשון" }],
    ["the old single note", {}],
    ["no note", { fulfillment_note: null }],
  ])("%s, by a business that delivers to listed cities", async (_name, gb) => {
    fixture.gb = gb;
    await renderPage();
    await waitFor(() => expect(get).toHaveBeenCalledWith("/producers/p-1"));
    await act(async () => {});
    expect(screen.queryByTestId("delivery-checker")).toBeNull();
  });
});

describe("the business is read once", () => {
  it("fetches the business once, not on every 30-second refresh", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await renderPage();
      await screen.findByTestId("mini-map");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });
      // Let the refreshed group commit and any effect it triggers run.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(50);
      });
      const calls = (u) => get.mock.calls.filter(([url]) => url === u).length;
      // The refresh did run (control), and it did not refetch the business.
      expect(calls("/group-buys/gb-1")).toBe(2);
      expect(calls("/producers/p-1")).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

// MEH-2615: how to receive the group is one titled section. The business row is
// outside it, and since Sapir's 12/12 review it comes BEFORE it, under the title
// (GroupBuyFields.test.jsx holds the order against the title).
// Cells: note × map shown / hidden.
describe("the pickup and delivery section", () => {
  const TITLE = "group_buys.detail.fulfillment_title";

  it("holds the heading, the note and the map; the business row is outside, before it", async () => {
    await renderPage();
    const map = await screen.findByTestId("mini-map");
    const section = screen.getByTestId("group-buy-fulfillment");
    expect(section.querySelector("h2").textContent).toBe(TITLE);
    expect(section.textContent).toContain(GB.fulfillment_note);
    expect(section.contains(map)).toBe(true);
    const row = screen.getByTestId("group-buy-producer-link");
    expect(section.contains(row)).toBe(false);
    // DOCUMENT_POSITION_PRECEDING: the business row is earlier in reading order.
    expect(section.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });

  it("without a point: the heading and the note stay", async () => {
    fixture.producer = producer({ lat: null, lng: null });
    await renderPage();
    await waitFor(() => expect(get).toHaveBeenCalledWith("/producers/p-1"));
    await act(async () => {});
    expect(screen.queryByTestId("mini-map")).toBeNull();
    expect(screen.getByRole("heading", { name: TITLE })).toBeInTheDocument();
    expect(screen.getByTestId("group-buy-fulfillment-note").textContent).toBe(GB.fulfillment_note);
  });

  // Review #3900: nothing to say must not leave an empty section or a gap.
  it("without a note and without a point: no section at all", async () => {
    fixture.gb = { fulfillment_note: null };
    fixture.producer = producer({ lat: null, lng: null });
    await renderPage();
    await waitFor(() => expect(get).toHaveBeenCalledWith("/producers/p-1"));
    await act(async () => {});
    expect(screen.queryByTestId("group-buy-fulfillment")).toBeNull();
  });
});

// MEH-2651: new groups answer pickup and delivery separately. Cells: pickup
// only / delivery only / both / neither-but-old-note (legacy, covered above).
describe("pickup and delivery as two rows", () => {
  const TITLE = "group_buys.detail.fulfillment_title";
  const PICKUP = "מהמשק ביום שישי בין 8 ל-12";
  const DELIVERY = "לזכרון יעקב ובנימינה ביום ראשון";

  it("both: two labelled rows, pickup first", async () => {
    fixture.gb = { fulfillment_note: null, pickup_note: PICKUP, delivery_note: DELIVERY };
    await renderPage();
    const section = screen.getByTestId("group-buy-fulfillment");
    expect(section.querySelector("h2").textContent).toBe(TITLE);
    const pickup = screen.getByTestId("group-buy-pickup-note");
    const delivery = screen.getByTestId("group-buy-delivery-note");
    // MEH-3597: rows of the shared WhereSection (label in <b>, then the note).
    expect(pickup.querySelector("b").textContent.trim()).toBe("group_buys.detail.pickup_label");
    expect(pickup.textContent).toContain(PICKUP);
    expect(delivery.querySelector("b").textContent.trim()).toBe("group_buys.detail.delivery_label");
    expect(delivery.textContent).toContain(DELIVERY);
    expect(pickup.compareDocumentPosition(delivery) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByTestId("group-buy-fulfillment-note")).toBeNull();
  });

  it("pickup only: one row, no delivery row", async () => {
    fixture.gb = { fulfillment_note: null, pickup_note: PICKUP, delivery_note: null };
    await renderPage();
    expect(screen.getByRole("heading", { name: TITLE })).toBeInTheDocument();
    expect(screen.getByTestId("group-buy-pickup-note").textContent).toContain(PICKUP);
    expect(screen.queryByTestId("group-buy-delivery-note")).toBeNull();
  });

  it("delivery only: one row, no pickup row", async () => {
    fixture.gb = { fulfillment_note: null, pickup_note: null, delivery_note: DELIVERY };
    await renderPage();
    expect(screen.getByRole("heading", { name: TITLE })).toBeInTheDocument();
    expect(screen.getByTestId("group-buy-delivery-note").textContent).toContain(DELIVERY);
    expect(screen.queryByTestId("group-buy-pickup-note")).toBeNull();
  });

  it("split notes win over a leftover old note", async () => {
    fixture.gb = { pickup_note: PICKUP, delivery_note: null };
    await renderPage();
    expect(screen.getByTestId("group-buy-pickup-note")).toBeInTheDocument();
    expect(screen.queryByTestId("group-buy-fulfillment-note")).toBeNull();
  });
});

// MEH-2857 (Sapir 09/11): the fixed «→ חזרה לקבוצות הרכישה» top link led to a
// list the visitor may never have seen. The «→ חזרה» button that replaced it
// went on 15/12 (Sapir, MEH-3080). The page says where it lives instead:
// «בית › קבוצות רכישה» on a computer (the trail came back 15/12, MEH-3080).
describe("group buy page: location trail instead of the fixed list link (MEH-2857, MEH-3080)", () => {
  // «בית» comes from the component; the title is for screen readers only (the
  // h1 shows it).
  it("breadcrumb has 3 items: home, the group-buys list, the title (unlinked, sr-only)", async () => {
    await renderPage();
    const nav = screen.getByTestId("breadcrumb-nav");
    const items = within(nav).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(within(items[0]).getByRole("link")).toHaveAttribute("href", "/");
    expect(items[0]).toHaveTextContent("common.breadcrumb.home");
    expect(within(items[1]).getByRole("link")).toHaveAttribute("href", "/group-buys");
    expect(items[1]).toHaveTextContent("group_buys.list.hero_title");
    expect(within(items[2]).queryByRole("link")).toBeNull();
    expect(items[2]).toHaveTextContent(GB.title);
    expect(items[2]).toHaveClass("sr-only");
  });

  it("the fixed «→ חזרה לקבוצות הרכישה» link is gone; direct landing shows no «→ חזרה»", async () => {
    await renderPage();
    expect(screen.queryByText("group_buys.detail.back_to_list_arrow")).toBeNull();
    expect(screen.queryByTestId("history-back")).toBeNull();
  });

  // Sapir 15/12 (MEH-3080): no «→ חזרה» button on any page, also after an
  // arrival from inside the site.
  it("an arrival from inside the site shows no «→ חזרה» button", async () => {
    Object.defineProperty(window, "navigation", { value: { canGoBack: true }, configurable: true });
    try {
      await renderPage();
      expect(screen.queryByTestId("history-back")).toBeNull();
    } finally {
      delete window.navigation;
    }
  });
});

describe("the public closing date", () => {
  it("shows the Israel day for an instant after Israel midnight", async () => {
    fixture.gb = { deadline: "2098-12-31T23:30:00" };
    await renderPage();
    expect(screen.getByText(/deadline_prefix/)).toHaveTextContent("1 בינואר 2099");
  });
});
