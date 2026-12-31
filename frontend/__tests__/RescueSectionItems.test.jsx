// MEH-4421: the business-page block lists every own offer of one day — the bag
// first, then the single items — and titles each item by its own name.
import { describe, it, expect, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";

vi.mock("next-intl", () => ({
  useTranslations: (ns) => (key, vars) => {
    const k = ns === "rescue.home" ? `home.${key}` : key;
    return vars ? `${k}:${JSON.stringify(vars)}` : k;
  },
  useFormatter: () => ({ dateTime: () => "" }),
  useLocale: () => "he",
}));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));

const HOUR = 3600e3;
const row = (over) => ({
  qty_left: 1, qty_total: 1, price_agorot: 4000,
  pickup_start: new Date(Date.now() + HOUR).toISOString(),
  pickup_end: new Date(Date.now() + 2 * HOUR).toISOString(),
  producer: { id: "p-1" }, typical_items: [],
  ...over,
});
let rows = [];
vi.mock("@/lib/rescue", async (orig) => ({
  ...(await orig()),
  rescueBagsEnabled: () => true,
  fetchOffers: vi.fn(async () => rows),
}));

import { israelToday } from "@/lib/israel-date";
import RescueSection from "@/components/rescue/RescueSection";

const today = () => israelToday();

describe("RescueSection with single items", () => {
  it("a bag with no typical items has no title: the arrow stands beside the address, not on a row over it (MEH-4467)", async () => {
    rows = [row({ id: "b1", date: today(), producer: { id: "p-1", location_address: "רחוב המייסדים 12", location_city: "זכרון יעקב" } })];
    render(<RescueSection producer={{ id: "p-1" }} />);
    const card = await screen.findByTestId("rescue-section-card");
    expect(screen.queryByTestId("rescue-section-typical")).toBeNull();
    // On a row of its own the arrow came first; beside the address it comes after it.
    const address = screen.getByTestId("rescue-section-address");
    const arrow = within(card).getByTestId("rescue-section-arrow");
    expect(address).not.toContainElement(arrow);
    expect(address.compareDocumentPosition(arrow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows the bag first, then each item named, with its reason", async () => {
    rows = [
      row({ id: "i1", date: today(), item_name: "עוגת גבינה", reason: "cancelled_order" }),
      row({ id: "b1", date: today(), qty_left: 3, qty_total: 4, typical_items: ["לחם"] }),
      row({ id: "x9", date: today(), producer: { id: "other" }, item_name: "של מישהו אחר" }),
    ];
    render(<RescueSection producer={{ id: "p-1" }} />);
    await waitFor(() => expect(screen.getAllByTestId("rescue-section-card")).toHaveLength(2));
    const titles = screen.getAllByTestId("rescue-section-typical").map((el) => el.textContent);
    expect(titles[0]).toContain("section.typical");
    expect(titles[1]).toBe("עוגת גבינה");
    expect(screen.getByTestId("rescue-section-reason").textContent).toBe("reason.cancelled_order");
    expect(screen.getByText("section.title")).toBeTruthy();
    expect(screen.queryByText("של מישהו אחר")).toBeNull();
  });

  it("with items only, the heading is not «סל הפתעה»", async () => {
    rows = [row({ id: "i1", date: today(), item_name: "מגש פסטה" })];
    render(<RescueSection producer={{ id: "p-1" }} />);
    expect(await screen.findByText("home.title")).toBeTruthy();
    expect(screen.queryByText("section.title")).toBeNull();
    expect(screen.getByTestId("rescue-section-stock").textContent).toContain("row.left_short");
  });
});
