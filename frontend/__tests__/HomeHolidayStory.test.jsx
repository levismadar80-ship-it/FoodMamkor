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

describe("HomeHolidayStory server render (MEH-3994)", () => {
  it("the server HTML is empty even with a matching story, so a clock difference cannot mismatch hydration", () => {
    const html = renderToString(
      <NextIntlClientProvider locale="he" messages={messages} onError={() => {}}>
        <HomeHolidayStory stories={[STORY]} />
      </NextIntlClientProvider>,
    );
    expect(html).not.toContain("home-holiday-story");
  });
});

// MEH-3993, 05/12: with the holiday the server decided, the card is in the server
// HTML; before, it rendered only after hydration and pushed the page down.
describe("HomeHolidayStory — the server's holiday (MEH-3993, 05/12)", () => {
  const renderHtml = async (seed) => {
    const { renderToString } = await import("react-dom/server");
    return renderToString(
      <NextIntlClientProvider locale="he" messages={messages} onError={() => {}}>
        <HomeHolidayStory stories={[STORY]} initialSeed={seed} />
      </NextIntlClientProvider>,
    );
  };

  it("a seed with the story's holiday → the card is in the server HTML", async () => {
    expect(await renderHtml({ holiday: { key: "chanuka" }, shelf: null })).toContain('data-testid="home-holiday-story"');
  });

  it("a seed with no holiday → no card, whatever the browser's clock says", async () => {
    expect(await renderHtml({ holiday: null, shelf: null })).not.toContain("home-holiday-story");
  });
});
