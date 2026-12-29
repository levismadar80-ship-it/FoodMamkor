/**
 * Sapir 28/12/2026 — «האירועים ביומן שלכם» under the events: a calendar
 * subscription for the town picked. Rendered with the real he.json.
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "../messages/he.json";
import EventsCalendarCard from "@/components/EventsCalendarCard";
import { eventsFeedUrl } from "@/lib/calendar-links";

const show = (city) =>
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <EventsCalendarCard city={city} cityName={city} />
    </NextIntlClientProvider>,
  );

describe("EventsCalendarCard", () => {
  it("a town picked: its name, and links to its own feed", () => {
    show("תל אביב");
    expect(screen.getByRole("heading")).toHaveTextContent("אירועים בתל אביב, ביומן שלכם");
    const iphone = screen.getByTestId("events-feed-iphone").getAttribute("href");
    expect(iphone).toMatch(/^webcal:\/\/.*\/api\/events\/calendar\.ics\?city=/);
    expect(new URL(iphone.replace("webcal:", "https:")).searchParams.get("city")).toBe("תל אביב");
    // The town must survive the second encoding, inside Google's own address.
    const google = new URL(screen.getByTestId("events-feed-google").getAttribute("href"));
    expect(google.searchParams.get("cid")).toBe(iphone);
  });

  it("a phone gets Google's note and no Google button, which works only on a computer", () => {
    show("");
    expect(screen.getByTestId("events-feed-google")).toHaveClass("max-md:hidden");
    expect(screen.getByText(he.events.list.calendar_feed.google_note)).not.toHaveClass("max-md:hidden");
  });

  it("no town: every event, with no empty city in the address", () => {
    show("");
    expect(screen.getByRole("heading")).toHaveTextContent("האירועים ביומן שלכם");
    expect(eventsFeedUrl("")).toMatch(/\/api\/events\/calendar\.ics$/);
  });
});
