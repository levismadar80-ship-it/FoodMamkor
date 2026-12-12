/**
 * MEH-3994: the home story. Real next-intl provider + real he.json; the
 * story's own copy is a fixture namespace.
 *
 * MEH-3080 (11/12): the story is ONE line inside the one seasonal section
 * (HomeHolidayShelf), not a card of its own. The section picks the story for
 * the holiday (lib/stories.js storyForHoliday through useActiveHoliday); this
 * component draws the line it is given. The picking rules that used to be
 * asserted here through the card are asserted on storyForHoliday below, and
 * the composition in HomeHolidayShelf.test.jsx.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));

import HomeHolidayStory from "@/app/[locale]/home/HomeHolidayStory";
import { storyForHoliday, STORIES } from "@/lib/stories";

const COPY = {
  eyebrow: "עונת המסיק",
  title: "השמן של השנה כבר בבקבוקים",
  preview: "משפט פתיחה לבדיקה.",
  cover_alt: "בקבוקי שמן זית",
  producer_name: "בית הבד",
};
const messages = { ...he, stories: { ...he.stories, items: { ...he.stories.items, oil_press: COPY } } };
const STORY = {
  slug: "oil-press",
  namespace: "stories.items.oil_press",
  producerSlug: "beit-bad",
  holidayKey: "chanuka",
  coverImage: "https://res.cloudinary.com/demo/image/upload/oil.jpg",
  published: true,
  structure: [],
};

const renderLine = (story, msgs = messages) =>
  render(
    <NextIntlClientProvider locale="he" messages={msgs} onError={() => {}}>
      <HomeHolidayStory story={story} />
    </NextIntlClientProvider>,
  );

describe("HomeHolidayStory (MEH-3994, one line since MEH-3080)", () => {
  it("a story: one line, its eyebrow and its title linking to the story, in Hebrew", () => {
    renderLine(STORY);
    const line = screen.getByTestId("home-holiday-story");
    expect(line.tagName).toBe("P");
    expect(screen.getByText(COPY.eyebrow)).toBeTruthy();
    const link = screen.getByRole("link", { name: COPY.title });
    expect(link.getAttribute("href")).toBe("/stories/oil-press");
    // The cover and the preview stay on the story page: the line is short.
    expect(line.querySelector("img")).toBeNull();
    expect(line.textContent).not.toContain(COPY.preview);
    expect(line.querySelector("h2, h3")).toBeNull();
  });

  it("no story: renders nothing", () => {
    const { container } = renderLine(null);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("storyForHoliday — which story the line gets (MEH-3994)", () => {
  it.each([
    ["no stories at all", []],
    ["only a draft for the holiday", [{ ...STORY, published: false }]],
    ["a story for another holiday", [{ ...STORY, holidayKey: "sukkot" }]],
  ])("%s: none", (_label, stories) => {
    expect(storyForHoliday("chanuka", stories)).toBeNull();
  });

  it("no holiday: none", () => {
    expect(storyForHoliday(null, [STORY])).toBeNull();
  });

  // MEH-3997: the first published story is tied to חנוכה.
  it("the registry as shipped: during חנוכה, the line goes to the Gindi farm story", () => {
    const story = storyForHoliday("chanuka", STORIES);
    expect(story?.slug).toBe("gindi-farm");
    renderLine(story, he);
    const line = screen.getByTestId("home-holiday-story");
    expect(line.querySelector('a[href$="/stories/gindi-farm"]')).not.toBeNull();
    expect(line.textContent).toContain("חמישה זנים, בית בד אחד");
  });
});

// MEH-4300: the card waited for the browser and was then inserted, about 450px
// tall, above «מה קורה» (flows/65, CLS 0.57 on a phone). The server draws the
// line now; the section picks the holiday from the day the layout rendered
// with (useNow), so the server HTML and the hydration render agree (MEH-3861).
describe("HomeHolidayStory server render (MEH-4300)", () => {
  it("the server HTML holds the line when it gets a story", () => {
    const html = renderToString(
      <NextIntlClientProvider locale="he" messages={messages} onError={() => {}}>
        <HomeHolidayStory story={STORY} />
      </NextIntlClientProvider>,
    );
    expect(html).toContain('data-testid="home-holiday-story"');
    expect(html).toContain('href="/stories/oil-press"');
  });

  it("no story: the server HTML holds nothing", () => {
    const html = renderToString(
      <NextIntlClientProvider locale="he" messages={messages} onError={() => {}}>
        <HomeHolidayStory story={null} />
      </NextIntlClientProvider>,
    );
    expect(html).not.toContain("home-holiday-story");
  });
});
