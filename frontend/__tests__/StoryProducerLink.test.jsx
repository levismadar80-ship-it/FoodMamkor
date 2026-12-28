import { describe, it, expect, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";

import he from "../messages/he.json";

/**
 * MEH-4300 — /stories/<slug> ends on a link to its business. When the
 * business is not there (by-slug answers 404, as on staging for the farm),
 * the link would lead to a 404, and the link crawl went red once the home
 * card made the story reachable. A definite 404 drops the link; a failed read
 * (timeout, 5xx) keeps it, because the business most likely exists.
 */

const lookup = (ns) => (key) => `${ns ? `${ns}.` : ""}${key}`.split(".").reduce((o, k) => o?.[k], he);
vi.mock("next-intl/server", () => {
  const make = (ns) => {
    const t = (key, vars) => {
      const v = lookup(ns)(key);
      if (typeof v !== "string") return key;
      return vars ? v.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? "") : v;
    };
    t.rich = t;
    t.raw = (key) => lookup(ns)(key) ?? [];
    return t;
  };
  return {
    setRequestLocale: () => {},
    getTranslations: async (arg) => make(typeof arg === "string" ? arg : arg?.namespace),
  };
});
vi.mock("next-intl", () => ({ useTranslations: (ns) => (key) => lookup(ns)(key) ?? key }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
  default: ({ fill, priority, unoptimized, ...props }) => <img {...props} />,
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("notFound");
  },
}));
vi.mock("@/components/ProducerCard", () => ({
  default: ({ producer }) => <div data-testid="producer-card">{producer.name}</div>,
}));
// A plain stub, not vi.fn: a vi.fn whose implementation throws is reported
// as the test's own error even when the page catches it.
let answer = async () => ({ ok: true, status: 200, json: async () => ({}) });
vi.mock("@/lib/server-fetch", () => ({ serverFetch: (...a) => answer(...a) }));
const serverFetch = {
  mockReset: () => {},
  mockResolvedValue: (v) => {
    answer = async () => v;
  },
  mockImplementation: (fn) => {
    answer = fn;
  },
};

import StoryPage from "@/app/[locale]/stories/[slug]/page";
import { publishedStories } from "@/lib/stories";

const story = publishedStories()[0];
const renderStory = async () =>
  render(await StoryPage({ params: Promise.resolve({ locale: "he", slug: story.slug }) }));
const businessLink = (container) =>
  container.querySelector(`[data-testid="story-producer"] a[href="/${story.producerSlug}"]`);

describe("MEH-4300 · the story's business link", () => {
  beforeEach(() => serverFetch.mockReset());

  it("a found business: card and link", async () => {
    serverFetch.mockResolvedValue({ ok: true, status: 200, json: async () => ({ id: "1", name: "חוות גינדי" }) });
    const { container, queryByTestId } = await renderStory();
    expect(queryByTestId("producer-card")).not.toBeNull();
    expect(businessLink(container)).not.toBeNull();
  });

  it("by-slug answers 404: no card and no link to a missing page", async () => {
    serverFetch.mockResolvedValue({ ok: false, status: 404, json: async () => ({}) });
    const { container, queryByTestId } = await renderStory();
    expect(queryByTestId("producer-card")).toBeNull();
    expect(businessLink(container)).toBeNull();
    // the story itself still renders
    expect(container.querySelector("h1")).not.toBeNull();
  });

  it("a failed read (timeout) keeps the link", async () => {
    serverFetch.mockImplementation(async () => {
      throw new Error("timeout");
    });
    const { container, queryByTestId } = await renderStory();
    expect(queryByTestId("producer-card")).toBeNull();
    expect(businessLink(container)).not.toBeNull();
  });

  it("a 5xx keeps the link", async () => {
    serverFetch.mockResolvedValue({ ok: false, status: 503, json: async () => ({}) });
    const { container } = await renderStory();
    expect(businessLink(container)).not.toBeNull();
  });
});
