/**
 * MEH-3994: the stories registry. Only a published story is reachable — by
 * slug (its page) or by holiday (the home card).
 */
import { describe, it, expect } from "vitest";
import { STORIES, publishedStories, storyBySlug, storyForHoliday, storyPath } from "@/lib/stories";
import { buildGuideBlocks } from "@/lib/guide-blocks";
import he from "@/messages/he.json";
import en from "@/messages/en.json";

/** @param {object} messages @param {string} path */
const lookup = (messages, path) => path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), messages);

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
  });

  // MEH-3997: a published story renders every block from messages; a key
  // missing in either language would print the raw key on the page.
  it.each([["he", he], ["en", en]])("every published story has all its copy in %s", (_lang, messages) => {
    expect(publishedStories().length).toBeGreaterThan(0);
    for (const s of publishedStories()) {
      const missing = [];
      const t = (key) => {
        const v = lookup(messages, `${s.namespace}.${key}`);
        if (typeof v !== "string" || !v.trim()) missing.push(key);
        return v;
      };
      for (const key of ["eyebrow", "title", "preview", "cover_alt", "producer_name"]) t(key);
      buildGuideBlocks(s.structure, t);
      expect(missing).toEqual([]);
    }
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

  it("the shipped registry offers exactly its published stories", () => {
    expect(storySitemapPages().map((r) => r.path)).toEqual(publishedStories().map((s) => `/stories/${s.slug}`));
    expect(storySitemapPages().map((r) => r.path)).toContain("/stories/gindi-farm");
  });
});
