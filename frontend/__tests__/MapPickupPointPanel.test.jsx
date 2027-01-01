/**
 * MEH-3756 — the phone map's picked card, when the tapped pin is a pickup
 * point or a market stand: its days and «הוראות איסוף», Waze / Google Maps to
 * the point (exact points only), and «לדף בית העסק». Every other pin (a branch,
 * or a pick from the list) gets the same nav + button, without the pickup
 * details (one card for all pins, Sapir 25/11). Rendered with the real he.json.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/i18n/navigation", async () => {
  const { default: NextLink } = await import("next/link");
  return { Link: (props) => <NextLink {...props} prefetch={false} /> };
});

// MEH-4622: the picked card's open-now / offers / contact / heart row has its
// own test (MapPickedCardExtras.test.jsx); here it is out of the way.
vi.mock("@/app/[locale]/map/components/MapPickedCardExtras", () => ({
  default: () => null,
  MapPickedCardActions: ({ part }) => <span data-testid={`actions-stub-${part}`}>{part}</span>,
}));

vi.mock("@/components/MapProducerCard", () => ({
  default: ({ producer }) => <div data-testid="map-producer-card">{producer.name}</div>,
}));

import MapPickupPointPanel, { isPickupPoint, panelPoint } from "@/app/[locale]/map/components/MapPickupPointPanel";
import MobileSheetSelectedCard from "@/app/[locale]/map/components/MobileSheetSelectedCard";

const producer = { id: "7e57a6f0-0000-4000-8000-000000000007", slug: "meshek-dugma", name: "משק הדוגמה" };
const point = (over = {}) => ({
  kind: "pickup",
  label: "נקודת איסוף בחדרה",
  lat: 32.43,
  lng: 34.92,
  precision: "exact",
  pickup_days: ["שלישי"],
  pickup_note: "נכנסים מהחצר האחורית",
  opening_hours: null,
  ...over,
});

const show = (location) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <MapPickupPointPanel producer={producer} location={location} />
    </NextIntlClientProvider>,
  );

describe("MapPickupPointPanel", () => {
  it("a pickup point: days, the note, nav to the point, and no page button (Sapir 21/12)", () => {
    show(point());
    // One day is said once, by the dated line (Sapir 27/12).
    expect(screen.getByTestId("map-pickup-panel").textContent.match(/יום שלישי/g)).toHaveLength(1);
    expect(screen.getByTestId("next-delivery").textContent).toMatch(/^האיסוף הבא: יום שלישי \d/);
    expect(screen.getByTestId("map-pickup-note").textContent).toBe("נכנסים מהחצר האחורית");
    const hrefs = within(screen.getByTestId("map-pickup-nav")).getAllByRole("link", { hidden: true }).map((anchor) => anchor.getAttribute("href"));
    expect(hrefs).toEqual([
      "https://waze.com/ul?ll=32.43,34.92&navigate=yes",
      "https://www.google.com/maps/dir/?api=1&destination=32.43,34.92",
    ]);
    expect(screen.queryByTestId("map-pickup-business-link")).toBeNull();
    expect(screen.queryByText("לדף בית העסק")).toBeNull();
  });

  it("a market stand gets the panel too", () => {
    show(point({ kind: "market_stand" }));
    expect(screen.getByTestId("map-pickup-panel")).toBeTruthy();
  });

  it("a branch pin: nav to the branch, no pickup details", () => {
    show(point({ kind: "branch", label: null, lat: 31.9, lng: 34.8, pickup_note: "לא אמור להופיע" }));
    expect(screen.getByTestId("map-pickup-panel")).toBeTruthy();
    expect(screen.queryByTestId("pickup-days")).toBeNull();
    expect(screen.queryByTestId("map-pickup-note")).toBeNull();
    const hrefs = within(screen.getByTestId("map-pickup-nav")).getAllByRole("link", { hidden: true }).map((anchor) => anchor.getAttribute("href"));
    expect(hrefs[0]).toBe("https://waze.com/ul?ll=31.9,34.8&navigate=yes");
    expect(isPickupPoint(null)).toBe(false);
  });

  it("an approximate branch (a home business) and no actions: no panel at all", () => {
    show(point({ kind: "branch", precision: "approximate" }));
    expect(screen.queryByTestId("map-pickup-panel")).toBeNull();
  });

  it("picked from the list (no location): the business's own point, not its pickup", () => {
    const withLocations = {
      ...producer,
      locations: [point({ lat: 32.1, lng: 34.9 }), point({ kind: "branch", lat: 31.5, lng: 34.6 })],
    };
    expect(panelPoint(withLocations, null).kind).toBe("branch");
    expect(panelPoint({ ...producer, locations: [point()] }, null).kind).toBe("pickup");
    expect(panelPoint(producer, null)).toBeNull();
    render(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <MapPickupPointPanel producer={withLocations} location={null} />
      </NextIntlClientProvider>,
    );
    expect(screen.queryByTestId("pickup-days")).toBeNull();
    const waze = within(screen.getByTestId("map-pickup-nav")).getAllByRole("link", { hidden: true })[0].getAttribute("href");
    expect(waze).toBe("https://waze.com/ul?ll=31.5,34.6&navigate=yes");
  });

  it("no usable point at all and no actions: no panel at all", () => {
    show(null);
    expect(screen.queryByTestId("map-pickup-panel")).toBeNull();
  });

  it("a point with nothing set: only the nav links", () => {
    show(point({ pickup_days: null, pickup_note: null }));
    expect(screen.queryByTestId("pickup-terms")).toBeNull();
    expect(screen.queryByTestId("map-pickup-note")).toBeNull();
    expect(screen.getByTestId("map-pickup-nav")).toBeTruthy();
  });

  it("an approximate pickup point: no nav links (the pin is not where she collects), its days still shown", () => {
    show(point({ precision: "approximate", pickup_note: null }));
    expect(screen.queryByTestId("map-pickup-nav")).toBeNull();
    expect(screen.getByTestId("next-delivery")).toBeTruthy();
    expect(screen.queryByTestId("map-picked-actions")).toBeNull();
  });

  it("several days and opening hours: every day is listed", () => {
    show(point({ pickup_days: ["שלישי", "שישי"], opening_hours: "16:00-19:00" }));
    const quiet = screen.getByTestId("pickup-terms").textContent;
    expect(quiet).toContain("איסוף בימים שלישי ושישי");
    expect(quiet).toContain("16:00-19:00");
  });

  // Sapir 1/1/2027 (option A, «איך הדף הזה נהיה ככה עמוס»): each time once.
  it("the next pickup carries that day's hours; name and cutoff share the quiet line; the note is folded", () => {
    render(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <MapPickupPointPanel
          producer={producer}
          location={point({ opening_hours: "Tue 17:00-19:00", order_cutoff_day: "שני", order_cutoff_time: "20:00", pickup_note: "במלון, בין 17:30-19:00" })}
          placeName="עיר ימים"
        />
      </NextIntlClientProvider>,
    );
    expect(screen.getByTestId("next-delivery").textContent).toMatch(/^האיסוף הבא: יום שלישי [\d.]+, 17:00–19:00$/);
    const panel = screen.getByTestId("map-pickup-panel").textContent;
    expect(panel).not.toContain("Tue");
    expect(panel.match(/17:00/g)).toHaveLength(1);
    expect(screen.getByTestId("pickup-terms").textContent).toBe("עיר ימים · מקבלים הזמנות עד יום שני 20:00");
    expect(screen.getByTestId("map-selected-card-location").textContent).toBe("עיר ימים");
    const fold = screen.getByTestId("map-pickup-details");
    expect(fold.open).toBe(false);
    expect(within(fold).getByTestId("map-pickup-note").textContent).toBe("במלון, בין 17:30-19:00");
  });

  it("the phone's picked card mounts the panel for a pickup pin and for a branch", () => {
    const mount = (location) =>
      render(
        <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
          <MobileSheetSelectedCard selectedProducer={producer} selectedLocation={location} onClose={() => {}} />
        </NextIntlClientProvider>,
      );
    const { unmount } = mount(point());
    expect(screen.getByTestId("next-delivery")).toBeTruthy();
    unmount();
    mount(point({ kind: "branch" }));
    expect(screen.getByTestId("map-producer-card")).toBeTruthy();
    expect(screen.queryByTestId("pickup-days")).toBeNull();
  });

  it("Sapir 20/12 + 21/12: Waze, Google Maps and the contact / heart are ONE row, no page button", () => {
    render(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <MobileSheetSelectedCard selectedProducer={producer} selectedLocation={point({ kind: "branch" })} onClose={() => {}} />
      </NextIntlClientProvider>,
    );
    const row = screen.getByTestId("map-picked-actions");
    expect(screen.queryByTestId("map-pickup-business-link")).toBeNull();
    // The way to the business page is the card's own chevron and the tap on a
    // picked card (MapProducerCard, mocked here; MapProducerCard.test.jsx).
    const nav = within(row).getByTestId("map-pickup-nav");
    // Sapir 21/12: contact first, then Waze / Google Maps, the heart last.
    const actions = within(row).getAllByTestId(/^actions-stub-/);
    expect(actions).toHaveLength(2);
    expect(actions[0]).toHaveAttribute("data-testid", "actions-stub-contact");
    expect(actions[1]).toHaveAttribute("data-testid", "actions-stub-save");
    // Sapir 21/12: a word under each icon (Google Maps / Apple Maps style).
    // The word is the link's name; the longer «פתיחה ב-…» is its tooltip.
    const links = within(nav).getAllByRole("link", { hidden: true });
    expect(links).toHaveLength(2);
    expect(actions[0].compareDocumentPosition(links[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(links[0].compareDocumentPosition(links[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(links[1].compareDocumentPosition(actions[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(links.map((a) => a.textContent)).toEqual(["Waze", "מפות Google"]);
    expect(links.map((a) => a.getAttribute("title"))).toEqual(["פתיחה ב-Waze", "פתיחה במפות Google"]);
    expect(links.every((a) => !a.hasAttribute("aria-label"))).toBe(true);
  });
});
