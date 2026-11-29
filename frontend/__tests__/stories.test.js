/**
 * MEH-3994: the stories registry. Only a published story is reachable — by
 * slug (its page) or by holiday (the home card).
 */
import { describe, it, expect } from "vitest";
import { STORIES, publishedStories, storyBySlug, storyForHoliday, storyPath } from "@/lib/stories";

const story = (over) => ({
  slug: "oil-press",
  namespace: "stories.items.oil_press",
  producerSlug: "beit-bad",
  holidayKey: "chanuka",
  coverImage: "https://res.cloudinary.com/demo/image/upload/oil.jpg",
  published: true,
  structure: [{ type: "p", key: "b0" }],
  ...over,
});

describe("stories registry (MEH-3994)", () => {
  it("every registered story has a slug, a namespace under stories.items, a business and a cover", () => {
    for (const s of STORIES) {
      expect(s.slug).toMatch(/^[a-z0-9-]+$/);
      expect(s.namespace.startsWith("stories.items.")).toBe(true);
      expect(s.producerSlug).toBeTruthy();
      expect(s.coverImage).toMatch(/^https:\/\/res\.cloudinary\.com\//);
    }
    // No story is live yet: Sapir's first story arrives in its own commit.
    expect(publishedStories()).toEqual([]);
  });

  it("publishedStories drops drafts", () => {
    const list = [story(), story({ slug: "draft", published: false })];
    expect(publishedStories(list).map((s) => s.slug)).toEqual(["oil-press"]);
  });

  it("storyBySlug finds a published story and refuses a draft or an unknown slug", () => {
    const list = [story(), story({ slug: "draft", published: false })];
    expect(storyBySlug("oil-press", list)?.slug).toBe("oil-press");
    expect(storyBySlug("draft", list)).toBeNull();
    expect(storyBySlug("nope", list)).toBeNull();
  });

  it("storyForHoliday: none / one / several (the last registered wins), drafts never", () => {
    expect(storyForHoliday("chanuka", [])).toBeNull();
    expect(storyForHoliday(null, [story()])).toBeNull();
    expect(storyForHoliday("chanuka", [story()])?.slug).toBe("oil-press");
    expect(storyForHoliday("sukkot", [story()])).toBeNull();
    const several = [story({ slug: "a" }), story({ slug: "b" }), story({ slug: "c", published: false })];
    expect(storyForHoliday("chanuka", several)?.slug).toBe("b");
  });

  it("storyPath is /stories/<slug>", () => {
    expect(storyPath(story())).toBe("/stories/oil-press");
  });
});

import { storySitemapPages } from "@/lib/stories";

describe("stories in the sitemap (MEH-3994)", () => {
  it("only published stories become sitemap rows", () => {
    const list = [story(), story({ slug: "draft", published: false })];
    expect(storySitemapPages(list)).toEqual([
      { path: "/stories/oil-press", priority: 0.5, changeFrequency: "monthly" },
    ]);
  });

  it("the shipped registry adds no row while no story is published", () => {
    expect(storySitemapPages()).toEqual([]);
  });
});
