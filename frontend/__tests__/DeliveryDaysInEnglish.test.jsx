/**
 * A delivery day is stored as a Hebrew day name. The English business page
 * printed it as stored («שני»), which the /en place-name sweep read as the
 * town of Shani. Every surface that prints it names it in the page's language.
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import en from "@/messages/en.json";
import he from "@/messages/he.json";
import DeliveryBlock from "@/components/DeliveryBlock";
import PickupSchedule from "@/components/PickupSchedule";
import { PlaceNamesContext } from "@/lib/place-names-context";
import placeNames from "@/data/place-names-en.json";
import { DELIVERY_DAYS, daysText, deliveryDayText } from "@/lib/delivery-days";

vi.mock("@/components/DeliveryChecker", () => ({ default: () => null, isDeliveryCheckerUsable: () => false }));

const area = (id, city, delivery_day) => ({ id, city, min_order: 80, delivery_day });
const shown = (locale, areas) =>
  render(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? en : he} timeZone="Asia/Jerusalem">
      <PlaceNamesContext.Provider value={locale === "en" ? placeNames : null}>
        <DeliveryBlock areas={areas} />
      </PlaceNamesContext.Provider>
    </NextIntlClientProvider>,
  ).container.textContent;

describe("delivery days in the page's language", () => {
  it("names all seven days in English and leaves Hebrew as stored", () => {
    expect(DELIVERY_DAYS.map((d) => deliveryDayText(d, "en"))).toEqual(["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]);
    expect(DELIVERY_DAYS.map((d) => deliveryDayText(d, "he"))).toEqual(DELIVERY_DAYS);
    expect(daysText(["שני", "חמישי"], "he")).toBe("שני וחמישי");
    expect(daysText(["שני", "חמישי"], "en")).toBe("Monday and Thursday");
    expect(deliveryDayText("בתיאום", "en")).toBe("בתיאום");
  });

  it("prints a shared day and grouped days in English on /en, and in Hebrew on the Hebrew page", () => {
    const one = [area("1", "חיפה", "שני")];
    const two = [area("1", "חיפה", "שני"), area("2", "עכו", "רביעי")];
    expect(shown("en", one)).toContain("Monday");
    const grouped = shown("en", two);
    expect(grouped).toContain("Monday");
    expect(grouped).toContain("Wednesday");
    expect(grouped).not.toMatch(/שני|רביעי/);
    expect(shown("he", two)).toContain("ימי שני");
  });

  it.each([
    ["en", ["ראשון", "שני"], "Pickup on Sunday and Monday"],
    ["en", ["שני", "חמישי"], "Pickup on Monday and Thursday"],
    ["he", ["שני", "חמישי"], "שני וחמישי"],
  ])("names a pickup point's days in %s: %s", (locale, days, text) => {
    render(
      <NextIntlClientProvider locale={locale} messages={locale === "en" ? en : he} timeZone="Asia/Jerusalem">
        <PickupSchedule loc={{ pickup_days: days }} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByTestId("pickup-days").textContent).toContain(text);
  });
});
