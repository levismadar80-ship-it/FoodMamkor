import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";

/**
 * A list shows many hearts. With one shared label a screen-reader user hears
 * «הוסיפו למועדפים» three times and cannot tell which event each one saves
 * (Visual review on #7670). Every heart names its own item.
 */

vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
vi.mock("next/navigation", async (original) => ({
  ...(await original()),
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

const { default: CardHeart } = await import("@/components/CardHeart");
const { default: FavoriteButton } = await import("@/components/FavoriteButton");
const { default: SaveButton } = await import("@/components/SaveButton");
const { default: EventEntryRow } = await import("@/components/EventEntryRow");

const inLocale = (locale, node) => render(
  <NextIntlClientProvider locale={locale} messages={locale === "he" ? he : en} timeZone="Asia/Jerusalem">
    {node}
  </NextIntlClientProvider>,
);
const names = () => screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"));

describe.each([
  ["he", he],
  ["en", en],
])("hearts name their item (%s)", (locale, messages) => {
  const add = messages.favorites.button.add_aria;
  const quiet = messages.favorites.button.quiet_label;
  const card = messages.producer.card.favorites.aria;

  it("two business cards", () => {
    inLocale(locale, <>
      <CardHeart producer={{ id: "p1", name: "מאפיית הגליל" }} />
      <CardHeart producer={{ id: "p2", name: "חוות העמק" }} />
    </>);
    expect(names()).toEqual([`${card}: מאפיית הגליל`, `${card}: חוות העמק`]);
  });

  it("the business page and the map card", () => {
    inLocale(locale, <>
      <FavoriteButton producerId="p1" producerName="מאפיית הגליל" variant="gallery" />
      <FavoriteButton producerId="p2" producerName="חוות העמק" variant="action" />
    </>);
    expect(names()).toEqual([`${add}: מאפיית הגליל`, `${quiet}, ${add}: חוות העמק`]);
  });

  it("a recipe, and no loose colon when the name is missing", () => {
    inLocale(locale, <>
      <SaveButton itemType="recipe" itemId="r1" itemName="עוגת תפוחים" />
      <SaveButton itemType="recipe" itemId="r2" itemName="" />
    </>);
    expect(names()).toEqual([`${add}: עוגת תפוחים`, add]);
  });

  it("rows of the events list", () => {
    const entry = (id, title) => ({ id, title, kind: "event", start_at: "2027-01-05T10:00:00+02:00", date: "2027-01-05", price: 0 });
    inLocale(locale, <>
      <EventEntryRow entry={entry("e1", "שוק איכרים")} freeLabel="-" />
      <EventEntryRow entry={entry("e2", "סדנת גבינות")} freeLabel="-" />
    </>);
    expect(names()).toEqual([`${add}: שוק איכרים`, `${add}: סדנת גבינות`]);
  });
});
