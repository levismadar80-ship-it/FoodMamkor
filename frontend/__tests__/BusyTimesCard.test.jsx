import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import BusyTimesCard from "@/components/producer/BusyTimesCard";
import he from "../messages/he.json";

// MEH-4621 — hidden on null or a bad payload; seven days with the top day
// marked; the contacts row only when some day has contacts.
vi.mock("next-intl", () => ({
  useTranslations: (ns) => (k, v) => `${ns}.${k}${v ? JSON.stringify(v) : ""}`,
  useLocale: () => "en",
}));

const days = (views, contacts = [0, 0, 0, 0, 0, 0, 0]) =>
  views.map((v, i) => ({ weekday: i, views: v, contacts: contacts[i] }));

describe("BusyTimesCard", () => {
  it("renders nothing on null, junk, or fewer than seven days", () => {
    expect(render(<BusyTimesCard busy={null} />).container.firstChild).toBeNull();
    expect(render(<BusyTimesCard busy="x" />).container.firstChild).toBeNull();
    const short = { days: days([1, 2]), top_weekday: 1, top_from_hour: 8, top_to_hour: 11 };
    expect(render(<BusyTimesCard busy={short} />).container.firstChild).toBeNull();
  });

  it("seven days, the top line with the hours, no contacts row when none", () => {
    render(<BusyTimesCard busy={{ days: days([0, 3, 2, 1, 4, 15, 0]), top_weekday: 5, top_from_hour: 8, top_to_hour: 11 }} />);
    for (let d = 0; d < 7; d++) expect(screen.getByTestId(`insights-busy-day-${d}`)).toBeTruthy();
    const top = screen.getByTestId("insights-busy-times-top").textContent;
    expect(top).toContain('"from":"08:00"');
    expect(top).toContain('"to":"11:00"');
    expect(top).toContain('"day":"Friday"');
    expect(screen.queryByTestId("insights-busy-contacts-5")).toBeNull();
  });

  it("a stretch to midnight reads 00:00, and contacts show on every day once any day has one", () => {
    render(
      <BusyTimesCard
        busy={{ days: days([5, 5, 5, 5, 5, 5, 5], [0, 0, 0, 0, 0, 2, 0]), top_weekday: 0, top_from_hour: 21, top_to_hour: 24 }}
      />,
    );
    expect(screen.getByTestId("insights-busy-times-top").textContent).toContain('"to":"00:00"');
    expect(screen.getByTestId("insights-busy-contacts-0")).toBeTruthy();
    expect(screen.getByTestId("insights-busy-contacts-5").textContent).toContain('"count":2');
  });
});


it("uses idiomatic Hebrew dual forms for two visits and two contacts", async () => {
  const { createTranslator } = await vi.importActual("next-intl");
  const t = createTranslator({
    locale: "he",
    messages: he,
    namespace: "dashboard.producer.analytics.busy_times",
  });
  expect(t("contacts_short", { count: 2 })).toBe("שתי פניות");
  expect(t("day_sr", { day: "יום ג׳", views: 2, contacts: 2 })).toBe(
    "יום ג׳: שתי כניסות, שתי פניות",
  );
});
