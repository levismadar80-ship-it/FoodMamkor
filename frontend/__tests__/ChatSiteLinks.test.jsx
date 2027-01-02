// The chat widget links exactly the site paths on lib/site-pages.js and
// leaves every other path as text, so a made-up path never 404s (20/11).
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";
import { sitePageLabel, splitNamedLinks, splitSiteLinks, SITE_PAGES } from "../lib/site-pages";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));

import ChatMessageText from "../components/ChatMessageText";

describe("splitSiteLinks", () => {
  it("turns a listed path into a link and keeps the text around it", () => {
    expect(splitSiteLinks("המחירון בעמוד /join/pricing. תודה")).toEqual([
      { type: "text", value: "המחירון בעמוד " },
      { type: "link", href: "/join/pricing", key: "pricing" },
      { type: "text", value: ". תודה" },
    ]);
  });

  it("leaves an unlisted path, a URL and a mid-word slash as text", () => {
    for (const text of ["ראו /join/pricing-old", "https://example.com/map", "a/map", "1/2"]) {
      expect(splitSiteLinks(text).every((p) => p.type === "text")).toBe(true);
    }
  });

  it("links a path written with a trailing slash and keeps the slash as text", () => {
    expect(splitSiteLinks("ראו /map/ עכשיו")).toEqual([
      { type: "text", value: "ראו " },
      { type: "link", href: "/map", key: "map" },
      { type: "text", value: "/ עכשיו" },
    ]);
  });

  it("links a path written right after a Hebrew letter", () => {
    expect(splitSiteLinks("ב/map").map((p) => p.type)).toEqual(["text", "link"]);
  });

  it("returns no parts for an empty answer", () => {
    expect(splitSiteLinks("")).toEqual([]);
  });

  it("names a page by the words another screen already uses for it", () => {
    expect(["my_orders", "map"].map(sitePageLabel)).toEqual(["my_orders.title", "chat.pages.map"]);
  });

  it("calls every guide by the title of the guide itself", () => {
    const guides = Object.values(SITE_PAGES).filter((key) => key.startsWith("guide_"));
    expect(guides.length).toBeGreaterThan(5);
    const kind = { he: " (מדריך לבתי עסק)", en: " (guide for businesses)" };
    for (const [lang, msgs] of Object.entries({ he, en }))
      for (const key of guides) expect(msgs.chat.pages[key]).toBe(msgs.guides[key.slice("guide_".length)].title + kind[lang]);
  });
});

// Sapir 26/12: a business the assistant found is one tap away.
describe("splitNamedLinks", () => {
  const farm = { text: "משק כהן", href: "/meshek-cohen" };

  it("links each name to its page, every time it is written", () => {
    expect(splitNamedLinks("יש את משק כהן. משק כהן שולח.", [farm]).map((p) => p.href ?? p.value)).toEqual([
      "יש את ", "/meshek-cohen", ". ", "/meshek-cohen", " שולח.",
    ]);
  });

  it("takes the longer of two names that start together", () => {
    const sons = { text: "משק כהן ובניו", href: "/cohen-sons" };
    expect(splitNamedLinks("משק כהן ובניו", [farm, sons])).toEqual([{ type: "link", href: "/cohen-sons", label: sons.text }]);
  });

  it("keeps the text when there is no name in it, no link, or an address that is not ours", () => {
    for (const links of [[], [farm], [{ text: "שלום", href: "https://example.com" }], [{ text: "שלום", href: "//example.com" }], [{ text: "", href: "/x" }]]) {
      expect(splitNamedLinks("שלום", links)).toEqual([{ type: "text", value: "שלום" }]);
    }
  });
});

describe("ChatMessageText", () => {
  it("links a whole name only: a prefix before a long name, never inside a word", () => {
    const label = (/** @type {string} */ text, /** @type {string} */ name) =>
      splitNamedLinks(text, [{ text: name, href: "/x" }]).filter((p) => p.type === "link").length;
    expect(label("אפשר לקנות במשק כהן.", "משק כהן")).toBe(1);
    expect(label("הסדנה לחם, ואז הלחם והלחמניות", "לחם")).toBe(1);
    expect(label("משק כהנים", "משק כה")).toBe(0);
  });

  it("links a page path and a found business in one answer", () => {
    render(
      <NextIntlClientProvider locale="he" messages={he}>
        <ChatMessageText text="משק כהן מוכר גבינות. עוד במפה: /map" links={[{ text: "משק כהן", href: "/meshek-cohen" }]} />
      </NextIntlClientProvider>,
    );
    expect(screen.getAllByTestId("chat-site-link").map((a) => [a.getAttribute("href"), a.textContent])).toEqual([
      ["/meshek-cohen", "משק כהן"],
      ["/map", he.chat.pages.map],
    ]);
  });

  it("renders each listed path as a link labelled with the page name", () => {
    render(
      <NextIntlClientProvider locale="he" messages={he}>
        <ChatMessageText text="המחירון בעמוד /join/pricing, וההרשמה ב-/register/producer." />
      </NextIntlClientProvider>,
    );
    const links = screen.getAllByTestId("chat-site-link");
    expect(links.map((a) => [a.getAttribute("href"), a.textContent])).toEqual([
      ["/join/pricing", he.chat.pages.pricing],
      ["/register/producer", he.chat.pages.register_business],
    ]);
  });
});
