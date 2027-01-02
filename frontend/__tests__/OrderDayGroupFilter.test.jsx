// MEH-4232 — the day sheet for ONE place only: a pickup-point host or a driver
// gets her own group, never another place's buyers (data minimisation).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";
import { useRouter as getTestRouter } from "@/i18n/navigation";

let search = "d=2026-12-04";
// Reuse setup.js's shared locale-aware Link/router test stand-in.
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(search) }));
vi.mock("@/lib/use-israel-today", () => ({ default: () => "2026-12-03" }));
let role = "producer";
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: { role } }) }));
vi.mock("@/lib/order-handover", async (orig) => ({ ...(await orig()), loadHandoverLink: () => Promise.resolve({ active: false, expires_at: null }) }));
const accepted = vi.fn();
const prep = vi.fn();
vi.mock("@/lib/product-orders", async (orig) => ({ ...(await orig()), loadAcceptedOrders: () => accepted() }));
vi.mock("@/lib/daily-stock-owner", async (orig) => ({ ...(await orig()), loadPrepList: () => prep() }));

import { dayPlace, filterToGroup, groupDay, packLinesOf, placeCount } from "@/lib/order-day";
import DaySheetClient from "@/app/[locale]/producer/dashboard/orders/day/DaySheetClient";

let n = 0;
function order(over = {}) {
  n += 1;
  return {
    id: `0d000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    status: "confirmed", fulfilment: "pickup",
    slot_start: "2026-12-04T07:00:00Z", slot_end: "2026-12-04T08:00:00Z",
    items: [{ name: "חלה", qty: 2, unit_price_agorot: 2800, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }],
    customer_name: `לקוחה ${n}`, customer_phone: "972501234567",
    delivery_city: null, delivery_address: null, place_label: null, note: null, owed: false,
    ...over,
  };
}

const A = order({ place_label: "נקודה א", customer_name: "אורנה אלפא", customer_phone: "972501111111", items: [{ name: "עוגת א", qty: 3, price_unit: "unit" }] });
const B = order({ place_label: "נקודה ב", customer_name: "בנימין בטא", customer_phone: "972502222222", items: [{ name: "עוגת ב", qty: 1, price_unit: "unit" }] });
const B2 = order({ place_label: "נקודה ב", customer_name: "בתיה בטא", customer_phone: "972503333333", items: [{ name: "עוגת ב", qty: 2, price_unit: "unit" }] });
const Z = order({ fulfilment: "delivery", place_label: "אזור צפון", customer_name: "זהבה זטא", customer_phone: "972504444444", delivery_city: "חיפה", delivery_address: "הנביאים 3" });

function show(query) {
  search = query;
  return render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <DaySheetClient />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  role = "producer";
  accepted.mockReset();
  prep.mockReset();
  prep.mockResolvedValue([{ day: "2026-12-04", lines: [{ product_id: "p", variant_id: null, name: "עוגת א", variant_name: null, confirmed: 99 }] }]);
});

describe("filterToGroup / packLinesOf / placeCount", () => {
  const day = groupDay([A, B, B2, Z], "2026-12-04");
  it("no filter returns the whole day", () => {
    expect(filterToGroup(day, dayPlace(new URLSearchParams()))).toBe(day);
    expect(placeCount(day)).toBe(3);
  });
  it("a point keeps only that pickup group and no delivery", () => {
    const only = filterToGroup(day, { kind: "point", label: "נקודה ב" });
    expect(only.count).toBe(2);
    expect(only.deliveries).toEqual([]);
    expect(JSON.stringify(only)).not.toContain("אורנה");
    expect(JSON.stringify(only)).not.toContain("972501111111");
  });
  it("a zone keeps only that delivery group", () => {
    const only = filterToGroup(day, { kind: "zone", label: "אזור צפון" });
    expect(only.count).toBe(1);
    expect(only.pickups).toEqual([]);
  });
  it("an unknown place is an empty day", () => {
    expect(filterToGroup(day, { kind: "point", label: "אין כזו" }).count).toBe(0);
  });
  it("a pickup and delivery zone with the same label remain distinct in both directions", () => {
    const same = groupDay([B, { ...Z, place_label: B.place_label }], "2026-12-04");
    const point = filterToGroup(same, dayPlace(new URLSearchParams({ point: B.place_label })));
    expect(point.pickups[0].orders).toEqual([B]);
    expect(point.deliveries).toEqual([]);
    const zone = filterToGroup(same, dayPlace(new URLSearchParams({ zone: B.place_label })));
    expect(zone.pickups).toEqual([]);
    expect(zone.deliveries[0].orders).toEqual([{ ...Z, place_label: B.place_label }]);
  });
  it("preserves separate variant, options and weight-unit pack rows and their keys", () => {
    const line = { name: "דבש", qty: 2, variant_name: "קטן", price_unit: "unit" };
    const only = groupDay([{ ...B, items: [
      line, line, { ...line, variant_name: "גדול" },
      { ...line, options: [{ name: "אריזה", qty: 2 }] },
      { ...line, price_unit: "kg" },
    ] }], "2026-12-04");
    const lines = packLinesOf(only);
    expect(lines.map((l) => l.confirmed)).toEqual([4, 2, 2, 2]);
    expect(new Set(lines.map((l) => l.packKey)).size).toBe(4);
    expect(lines[2].options).toEqual([{ name: "אריזה", qty: 2 }]);
    expect(lines[3].price_unit).toBe("kg");
  });
  it("does not merge identical labels across catalog identities, but merges the same and legacy identities", () => {
    const line = { name: "לחם", variant_name: "קטן", price_unit: "unit", qty: 2 };
    const make = (id, picks) => ({ id, items: picks });
    const selected = filterToGroup({
      count: 3,
      pickups: [{ label: "נקודה", orders: [
        make("first", [
          { ...line, product_id: "p1", variant_id: "v1" },
          { ...line, product_id: "p2", variant_id: "v2", qty: 3 },
          { ...line, product_id: "p1", variant_id: "v3", qty: 4 },
          line,
        ]),
        make("second", [
          { ...line, product_id: "p1", variant_id: "v1", qty: 5 },
          { ...line, product_id: null, variant_id: null, qty: 6 },
        ]),
      ] }],
      deliveries: [{ label: "נקודה", orders: [make("outside", [{ ...line, product_id: "p1", variant_id: "v1", qty: 99 }])] }],
    }, { kind: "point", label: "נקודה" });
    const rows = packLinesOf(selected);
    expect(rows.map(({ product_id, variant_id, confirmed }) => [product_id, variant_id, confirmed])).toEqual([
      ["p1", "v1", 7], ["p2", "v2", 3], ["p1", "v3", 4], [null, null, 8],
    ]);
    expect(new Set(rows.map((row) => row.packKey)).size).toBe(4);
  });

  it("0 groups: no places, no pack lines", () => {
    const none = groupDay([], "2026-12-04");
    expect(placeCount(none)).toBe(0);
    expect(packLinesOf(none)).toEqual([]);
  });
  it("packs from the shown orders only, summing a line", () => {
    const lines = packLinesOf(filterToGroup(day, { kind: "point", label: "נקודה ב" }));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ name: "עוגת ב", confirmed: 3 });
  });
});

describe("DaySheetClient with ?point= / ?zone=", () => {
  it("many places, filter off: every group has its own-list link, with the right href", async () => {
    accepted.mockResolvedValue([A, B, Z]);
    show("d=2026-12-04");
    await screen.findByTestId("order-day-sheet");
    const links = screen.getAllByTestId("order-day-only-link");
    expect(links).toHaveLength(3);
    expect(links.map((l) => l.getAttribute("href"))).toEqual(expect.arrayContaining([
      `/producer/dashboard/orders/day?d=2026-12-04&point=${encodeURIComponent("נקודה ב")}`,
      `/producer/dashboard/orders/day?d=2026-12-04&zone=${encodeURIComponent("אזור צפון")}`,
    ]));
    expect(screen.queryByTestId("order-day-filtered")).toBeNull();
    expect(screen.getAllByTestId("order-day-row")).toHaveLength(3);
    // Control for the filtered test below: unfiltered, point A's phone IS on the page.
    expect(screen.getByTestId("order-day-page")).toHaveTextContent("050-111-1111");
  });

  it("one unnamed pickup point plus one unnamed delivery zone: both groups can print separately", async () => {
    accepted.mockResolvedValue([{ ...A, place_label: null }, { ...Z, place_label: null }]);
    show("d=2026-12-04");
    await screen.findByTestId("order-day-sheet");
    const pickup = within(screen.getByTestId("order-day-pickups")).getByTestId("order-day-only-link");
    const delivery = within(screen.getByTestId("order-day-deliveries")).getByTestId("order-day-only-link");
    expect(pickup).toHaveAttribute("href", "/producer/dashboard/orders/day?d=2026-12-04&scope=pickup-unlabelled");
    expect(delivery).toHaveAttribute("href", "/producer/dashboard/orders/day?d=2026-12-04&scope=delivery-unlabelled");
  });

  it.each([
    ["pickup-unlabelled", "אורנה אלפא", "זהבה זטא", "עוגת א"],
    ["delivery-unlabelled", "זהבה זטא", "אורנה אלפא", "חלה"],
  ])("an explicit %s scope prints only its own unnamed bucket", async (scope, shown, excluded, packed) => {
    accepted.mockResolvedValue([{ ...A, place_label: null }, { ...Z, place_label: null }, B]);
    show(`d=2026-12-04&scope=${scope}`);
    await screen.findByTestId("order-day-sheet");
    const page = screen.getByTestId("order-day-page");
    expect(within(page).getAllByTestId("order-day-row")).toHaveLength(1);
    expect(page).toHaveTextContent(shown);
    expect(page).not.toHaveTextContent(excluded);
    expect(page).not.toHaveTextContent("בנימין בטא");
    expect(screen.getByTestId("order-day-pack")).toHaveTextContent(packed);
    expect(screen.getByTestId("order-day-print")).toBeInTheDocument();
  });

  it("a single real unnamed pickup bucket has no split link", async () => {
    accepted.mockResolvedValue([{ ...A, place_label: null }]);
    show("d=2026-12-04");
    await screen.findByTestId("order-day-sheet");
    expect(screen.queryByTestId("order-day-only-link")).toBeNull();
  });

  it("filter on: point B's list holds no name, phone, or pack line of point A or the zone", async () => {
    accepted.mockResolvedValue([A, B, B2, Z]);
    show(`d=2026-12-04&point=${encodeURIComponent("נקודה ב")}`);
    await screen.findByTestId("order-day-sheet");
    const page = screen.getByTestId("order-day-page");
    expect(within(page).getAllByTestId("order-day-row")).toHaveLength(2);
    for (const gone of ["אורנה אלפא", "050-111-1111", "זהבה זטא", "050-444-4444", "הנביאים 3", "עוגת א"]) {
      expect(page).not.toHaveTextContent(gone);
    }
    expect(page).toHaveTextContent("בנימין בטא");
    expect(page).toHaveTextContent("050-222-2222");
    // The pack list is this point's own: 3 × עוגת ב, not the server's 99 × עוגת א.
    const pack = screen.getByTestId("order-day-pack");
    expect(within(pack).getAllByTestId("order-day-pack-line")).toHaveLength(1);
    expect(pack).toHaveTextContent("עוגת ב");
    expect(screen.getByTestId("order-day-count")).toHaveTextContent("שתי הזמנות");
    expect(screen.getByTestId("order-day-filtered")).toHaveTextContent("נקודה ב");
    expect(screen.getByTestId("order-day-show-all").getAttribute("href")).toBe("/producer/dashboard/orders/day?d=2026-12-04");
    expect(screen.queryByTestId("order-day-only-link")).toBeNull();
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    try {
      fireEvent.click(screen.getByTestId("order-day-print"));
      expect(print).toHaveBeenCalledOnce();
    } finally {
      print.mockRestore();
    }
  });

  it("filter on a zone shows only that zone's deliveries", async () => {
    accepted.mockResolvedValue([A, B, Z]);
    show(`d=2026-12-04&zone=${encodeURIComponent("אזור צפון")}`);
    await screen.findByTestId("order-day-sheet");
    expect(screen.queryByTestId("order-day-pickups")).toBeNull();
    expect(screen.getByTestId("order-day-page")).not.toHaveTextContent("אורנה אלפא");
    expect(screen.getByTestId("order-day-page")).toHaveTextContent("זהבה זטא");
  });

  it("keeps the point selected when changing the date and ignores whole-day prep failures", async () => {
    const replace = getTestRouter().replace;
    replace.mockClear();
    accepted.mockResolvedValue([B, { ...A, slot_start: "2026-12-05T07:00:00Z" }]);
    prep.mockRejectedValue(new Error("whole-day prep unavailable"));
    show(`d=2026-12-04&point=${encodeURIComponent("נקודה ב")}`);
    await screen.findByTestId("order-day-sheet");
    expect(screen.getByTestId("order-day-pack")).toHaveTextContent("עוגת ב");
    fireEvent.click(within(screen.getByTestId("order-day-chips")).getAllByRole("radio")[1]);
    expect(replace).toHaveBeenCalledWith(
      `/producer/dashboard/orders/day?d=2026-12-05&point=${encodeURIComponent("נקודה ב")}`,
      { scroll: false },
    );
  });

  it("1 group: no own-list link (nothing to split)", async () => {
    accepted.mockResolvedValue([B, B2]);
    show("d=2026-12-04");
    await screen.findByTestId("order-day-sheet");
    expect(screen.queryByTestId("order-day-only-link")).toBeNull();
    expect(screen.getAllByTestId("order-day-row")).toHaveLength(2);
  });

  it("0 groups: empty message, no link, no print", async () => {
    accepted.mockResolvedValue([]);
    show("d=2026-12-04");
    await screen.findByTestId("order-day-empty");
    expect(screen.queryByTestId("order-day-only-link")).toBeNull();
    expect(screen.queryByTestId("order-day-print")).toBeNull();
  });

  it.each([
    ["mixed namespaces", "point=pointA&zone=zoneB"],
    ["empty point", "point="],
    ["blank zone", "zone=%20"],
    ["duplicate point", "point=pointA&point=pointA"],
    ["duplicate zone", "zone=zoneB&zone=zoneB"],
    ["unknown scope", "scope=unrecognised"],
    ["blank scope", "scope="],
    ["duplicate scopes", "scope=pickup-unlabelled&scope=pickup-unlabelled"],
    ["scope mixed with a named selector", "scope=pickup-unlabelled&point=pointA"],
  ])("a %s selector is empty with explicit recovery, never full day or printable", async (_case, query) => {
    accepted.mockResolvedValue([{ ...A, place_label: "pointA" }, { ...Z, place_label: "zoneB" }]);
    show(`d=2026-12-04&${query}`);
    await screen.findByTestId("order-day-empty");
    expect(screen.queryByTestId("order-day-row")).toBeNull();
    expect(screen.queryByTestId("order-day-pack")).toBeNull();
    expect(screen.queryByTestId("order-day-print")).toBeNull();
    expect(screen.getByTestId("order-day-show-all")).toHaveAttribute("href", "/producer/dashboard/orders/day?d=2026-12-04");
  });

  it("an unknown point shows the empty message and a way back to the whole day", async () => {
    accepted.mockResolvedValue([A, B]);
    show(`d=2026-12-04&point=${encodeURIComponent("אין כזו")}`);
    await screen.findByTestId("order-day-empty");
    expect(screen.getByTestId("order-day-show-all")).toBeInTheDocument();
    expect(screen.queryByTestId("order-day-row")).toBeNull();
    expect(screen.queryByTestId("order-day-pack")).toBeNull();
    expect(screen.queryByTestId("order-day-print")).toBeNull();
  });
});

describe("the link to one list (HandoverLinkCard on the day sheet)", () => {
  it("one place: the owner is offered a link; the whole day and an empty place are not", async () => {
    accepted.mockResolvedValue([A, B, B2, Z]);
    const { unmount } = show("d=2026-12-04&point=" + encodeURIComponent("נקודה ב"));
    expect(await screen.findByTestId("handover-link")).toHaveTextContent(he.dashboard.producer.orders.day.handover.body_pickup);
    unmount();
    const wholeDay = show("d=2026-12-04");
    await screen.findByText("אורנה אלפא");
    expect(screen.queryByTestId("handover-link")).toBeNull();
    wholeDay.unmount();
    show("d=2026-12-04&point=" + encodeURIComponent("אין כזו"));
    await screen.findByTestId("order-day-page");
    await waitFor(() => expect(accepted).toHaveBeenCalledTimes(3));
    expect(screen.queryByTestId("handover-link")).toBeNull();
  });
  it("a staff member sees the list but no link: the route refuses her", async () => {
    role = "consumer";
    accepted.mockResolvedValue([A, B, B2, Z]);
    show("d=2026-12-04&zone=" + encodeURIComponent("אזור צפון"));
    await screen.findByText("זהבה זטא");
    expect(screen.queryByTestId("handover-link")).toBeNull();
  });
});
