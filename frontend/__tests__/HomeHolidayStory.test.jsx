/**
 * MEH-3994: the home story card. Real next-intl provider + real he.json for
 * the shared «לסיפור המלא» label; the story's own copy is a fixture namespace.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const holidayMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/use-active-holiday", () => ({ default: holidayMock }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element -- test double for next/image
  default: ({ src, alt }) => <img src={src} alt={alt} />,
}));

import HomeHolidayStory from "@/app/[locale]/home/HomeHolidayStory";

const COPY = {
  eyebrow: "עונת המסיק",
  title: "השמן של השנה כבר בבקבוקים",
  preview: "משפט פתיחה לבדיקה.",
  cover_alt: "בקבוקי שמן זית",
  producer_name: "בית הבד",
};
const messages = { ...he, stories: { ...he.stories, items: { oil_press: COPY } } };
const STORY = {
  slug: "oil-press",
  namespace: "stories.items.oil_press",
  producerSlug: "beit-bad",
  holidayKey: "chanuka",
  coverImage: "https://res.cloudinary.com/demo/image/upload/oil.jpg",
  published: true,
  structure: [],
};

const renderCard = (stories) =>
  render(
    <NextIntlClientProvider locale="he" messages={messages} onError={() => {}}>
      <HomeHolidayStory stories={stories} />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  holidayMock.mockReset();
  holidayMock.mockReturnValue({ key: "chanuka", searchParams: { q: "שמן זית" } });
});

describe("HomeHolidayStory (MEH-3994)", () => {
  it("a published story for the holiday: one card linking to the story, in Hebrew", () => {
    renderCard([STORY]);
    const card = screen.getByTestId("home-holiday-story");
    expect(card).toBeTruthy();
    expect(screen.getByRole("heading", { name: COPY.title })).toBeTruthy();
    expect(screen.getByText(COPY.eyebrow)).toBeTruthy();
    expect(screen.getByText(COPY.preview)).toBeTruthy();
    expect(screen.getByText(he.stories.read_more)).toBeTruthy();
    expect(screen.getByRole("link").getAttribute("href")).toBe("/stories/oil-press");
    expect(screen.getByRole("img", { name: COPY.cover_alt }).getAttribute("src")).toContain("f_auto");
  });

  it.each([
    ["no stories at all", []],
    ["only a draft for the holiday", [{ ...STORY, published: false }]],
    ["a story for another holiday", [{ ...STORY, holidayKey: "sukkot" }]],
  ])("%s: renders nothing", (_label, stories) => {
    renderCard(stories);
    expect(screen.queryByTestId("home-holiday-story")).toBeNull();
  });

  it("no holiday: renders nothing", () => {
    holidayMock.mockReturnValue(null);
    renderCard([STORY]);
    expect(screen.queryByTestId("home-holiday-story")).toBeNull();
  });

  // MEH-3997: the first published story is tied to חנוכה.
  it("the registry as shipped: during חנוכה, one card to the Gindi farm story", () => {
    render(
      <NextIntlClientProvider locale="he" messages={he}>
        <HomeHolidayStory />
      </NextIntlClientProvider>,
    );
    const card = screen.getByTestId("home-holiday-story");
    expect(card.querySelector('a[href$="/stories/gindi-farm"]')).not.toBeNull();
    expect(card.textContent).toContain("חמישה זנים, בית בד אחד");
  });
});

import { renderToString } from "react-dom/server";

// MEH-4300: the card waited for the browser and was then inserted, about 450px
// tall, above «מה קורה» (flows/65, CLS 0.57 on a phone). The server draws it
// now; the holiday comes from the day the layout rendered with (useNow), so
// the server HTML and the hydration render agree (MEH-3861).
describe("HomeHolidayStory server render (MEH-4300)", () => {
  it("the server HTML holds the card when a story is tied to the holiday", () => {
    const html = renderToString(
      <NextIntlClientProvider locale="he" messages={messages} onError={() => {}}>
        <HomeHolidayStory stories={[STORY]} />
      </NextIntlClientProvider>,
    );
    expect(html).toContain('data-testid="home-holiday-story"');
    expect(html).toContain('href="/stories/oil-press"');
  });

  it("no story for the holiday: the server HTML holds nothing", () => {
    const html = renderToString(
      <NextIntlClientProvider locale="he" messages={messages} onError={() => {}}>
        <HomeHolidayStory stories={[{ ...STORY, holidayKey: "sukkot" }]} />
      </NextIntlClientProvider>,
    );
    expect(html).not.toContain("home-holiday-story");
  });
});
