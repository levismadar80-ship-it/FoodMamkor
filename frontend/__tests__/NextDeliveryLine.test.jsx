/**
 * MEH-3485 — «המשלוח הבא» on the business page: under each delivery-day
 * heading, and under the «מגיעים אלייך?» yes. Real he.json copy, frozen clock.
 * States: 0 lines (vacation · arranged bucket · flat rows · checker "no"),
 * 1 line (one shared day set, hoisted), many (one per day group).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import NextDeliveryLine from "@/components/NextDeliveryLine";
import he from "../messages/he.json";
import DeliveryBlock from "@/components/DeliveryBlock";
import DeliveryChecker from "@/components/DeliveryChecker";

vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(() => Promise.resolve({ data: [] })), post: vi.fn() },
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...p }) => <a href={href} {...p}>{children}</a>,
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/he/p/x",
}));

const D = he.group_buys.delivery;
const line = (date, city) =>
  (city ? D.next_delivery_city.replace("{city}", city) : D.next_delivery).replace("{date}", date);

// Tue 24/11/2026 09:00 Israel.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-24T07:00:00Z"));
  document.documentElement.lang = "he";
});
afterEach(() => vi.useRealTimers());

function renderIn(ui) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}} timeZone="Asia/Jerusalem">
      {ui}
    </NextIntlClientProvider>,
  );
}

const producer = (over = {}) => ({ id: 1, offers_delivery: true, availability_state: "accepting_orders", ...over });

describe("NextDeliveryLine in DeliveryBlock (MEH-3485)", () => {
  it("many: one date under each day group; none under «בתיאום מראש»", () => {
    const areas = [
      { id: 1, city: "חיפה", delivery_day: "שני", min_order: 100 },
      { id: 2, city: "עכו", delivery_day: "חמישי", min_order: 80 },
      { id: 3, city: "נהריה", min_order: 90 },
    ];
    renderIn(<DeliveryBlock areas={areas} producer={producer({ delivery_areas: areas })} />);
    // Beside the checker the list opens on a tap (Sapir 20/11).
    fireEvent.click(screen.getByTestId("delivery-list-toggle"));
    const lines = screen.getAllByTestId("next-delivery").map((n) => n.textContent);
    expect(lines).toEqual([line("יום שני 30.11"), line("יום חמישי 26.11")]);
  });

  it("1: one shared day set is hoisted, so one line", () => {
    const areas = [
      { id: 1, city: "חיפה", delivery_day: "שישי", min_order: 100 },
      { id: 2, city: "עכו", delivery_day: "שישי", min_order: 80 },
    ];
    renderIn(<DeliveryBlock areas={areas} producer={producer()} />);
    expect(screen.getAllByTestId("next-delivery").map((n) => n.textContent)).toEqual([line("יום שישי 27.11")]);
  });

  it("a single order cutoff moves the date: orders until Tuesday 08:00 are closed, so next week", () => {
    const areas = [{ id: 1, city: "חיפה", delivery_day: "רביעי", min_order: 100 }];
    const order_window = { tuesday: [{ open: "06:00", close: "08:00" }] };
    renderIn(<DeliveryBlock areas={areas} producer={producer({ order_window })} />);
    expect(screen.getByTestId("next-delivery").textContent).toBe(line("יום רביעי 2.12"));
  });

  it("0: on vacation, no line anywhere", () => {
    const areas = [{ id: 1, city: "חיפה", delivery_day: "שני", min_order: 100 }];
    renderIn(<DeliveryBlock areas={areas} producer={producer({ availability_state: "on_vacation" })} />);
    expect(screen.queryByTestId("next-delivery")).toBeNull();
  });

  it("0: rows with no day at all carry no date", () => {
    const areas = [{ id: 1, city: "חיפה", min_order: 100 }];
    renderIn(<DeliveryBlock areas={areas} producer={producer()} />);
    expect(screen.queryByTestId("next-delivery")).toBeNull();
  });
});

describe("NextDeliveryLine in DeliveryChecker (MEH-3485)", () => {
  const areas = [
    { city: "חיפה", delivery_day: "שני", delivery_days: ["שני", "חמישי"] },
    { city: "עכו" },
  ];
  const pick = (city) => {
    fireEvent.change(screen.getByRole("combobox"), { target: { value: city } });
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
  };

  it("yes with days: names the city and the nearest of its days", () => {
    renderIn(<DeliveryChecker offersDelivery areas={areas} producer={producer()} />);
    pick("חיפה");
    const result = screen.getByTestId("delivery-checker-result");
    expect(within(result).getByTestId("next-delivery").textContent).toBe(line("יום חמישי 26.11", "חיפה"));
  });

  it("one day: said once, by the date; several days or no date keep the day line (Sapir 27/12)", () => {
    const one = [{ city: "חיפה", delivery_day: "חמישי", min_order: 80 }];
    const { unmount } = renderIn(<DeliveryChecker offersDelivery areas={one} producer={producer()} />);
    pick("חיפה");
    expect(screen.getByTestId("checker-day-min").textContent).not.toContain("חמישי");
    expect(screen.getByTestId("next-delivery").textContent).toBe(line("יום חמישי 26.11", "חיפה"));
    unmount();
    const away = renderIn(<DeliveryChecker offersDelivery areas={one} producer={producer({ availability_state: "on_vacation" })} />);
    pick("חיפה");
    expect(screen.getByTestId("checker-day-min").textContent).toContain("חמישי");
    away.unmount();
    renderIn(<DeliveryChecker offersDelivery areas={areas} producer={producer()} />);
    pick("חיפה");
    expect(screen.getByTestId("checker-day-min").textContent).toBe("שני וחמישי");
  });

  it("yes without a day, and no: no date", () => {
    renderIn(<DeliveryChecker offersDelivery areas={areas} producer={producer()} />);
    pick("עכו");
    expect(screen.queryByTestId("next-delivery")).toBeNull();
    pick("אילת");
    expect(screen.getByTestId("delivery-checker-result").dataset.result).toBe("no");
    expect(screen.queryByTestId("next-delivery")).toBeNull();
  });
});

describe("NextDeliveryLine in English (MEH-3485)", () => {
  it("spells the month, so the date can't be read the wrong way round", async () => {
    const en = (await import("../messages/en.json")).default;
    document.documentElement.lang = "en";
    const areas = [{ id: 1, city: "Haifa", delivery_day: "שני", min_order: 100 }];
    render(
      <NextIntlClientProvider locale="en" messages={en} onError={() => {}} timeZone="Asia/Jerusalem">
        <DeliveryBlock areas={areas} producer={producer()} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByTestId("next-delivery").textContent).toBe("Next delivery: Monday November 30");
  });
});

// MEH-4452 follow-up: the date comes from the render moment (useNow), so it
// is in the server HTML instead of arriving after the paint and pushing the
// page down.
describe("NextDeliveryLine in the server HTML", () => {
  it("the line is rendered on the server, with the date", () => {
    const html = renderToString(
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}} timeZone="Asia/Jerusalem">
        <NextDeliveryLine days={["חמישי"]} producer={producer()} />
      </NextIntlClientProvider>,
    );
    expect(html).toContain('data-testid="next-delivery"');
    expect(html).toContain("26.11");
  });
});

// MEH-4452: the delivery checker's «המיקום שלי» button appears only after
// mount (geolocation is a browser fact), so the server HTML holds its place.
describe("the delivery checker holds the locate button's place (MEH-4452)", () => {
  it("an unseen, inert slot in the server HTML", () => {
    const host = document.createElement("div");
    host.innerHTML = renderToString(
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}} timeZone="Asia/Jerusalem">
        <DeliveryChecker offersDelivery areas={[{ city: "חיפה", delivery_days: ["שני"] }]} producer={producer()} />
      </NextIntlClientProvider>,
    );
    const slot = host.querySelector('[data-testid="delivery-checker-locate-slot"]');
    expect(slot).not.toBeNull();
    expect(slot.className).toContain("invisible");
    expect(slot.hasAttribute("inert")).toBe(true);
  });
});
