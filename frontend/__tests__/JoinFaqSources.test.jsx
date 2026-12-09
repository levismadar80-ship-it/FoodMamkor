import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import he from "../messages/he.json";

/**
 * MEH-4459 (Sapir 08/12, approved word for word): the /join answers that say
 * Google («google») and ChatGPT («new_site») find the page each carry a link
 * to the source that explains how, on its own line under the answer.
 */
const lookup = (ns) => (key) => `${ns ? `${ns}.` : ""}${key}`.split(".").reduce((o, k) => o?.[k], he);
vi.mock("next-intl/server", () => {
  const make = (ns) => {
    const t = (key) => lookup(ns)(key) ?? key;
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
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null, loading: false }) }));
vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
  default: ({ fill, priority, unoptimized, ...props }) => <img {...props} />,
}));
vi.mock("@/components/BusinessCtaLink", () => ({ default: ({ children }) => <a>{children}</a> }));
vi.mock("@/components/join/JoinFeatures", () => ({ default: () => <section data-testid="join-features" /> }));
vi.mock("@/components/join/JoinStickyBar", () => ({ default: () => <div data-testid="join-sticky-bar" /> }));

import JoinPage from "@/app/[locale]/join/page";

const params = { params: Promise.resolve({ locale: "he" }) };

describe("/join FAQ sources (MEH-4459)", () => {
  it.each([
    ["google", "ככה גוגל מסביר איך הוא מוצא עמודים", "https://developers.google.com/search/docs/fundamentals/how-search-works?hl=he", he.join.faq.q_google],
    ["new_site", "ככה OpenAI מסבירה איך ChatGPT מוצא אתרים (באנגלית)", "https://developers.openai.com/api/docs/bots", he.about_business.faq.new_site.q],
  ])("%s links to its source in a new tab, inside its own question", async (key, text, href, question) => {
    render(await JoinPage(params));
    const link = screen.getByTestId(`join-faq-source-${key}`);
    expect(link.textContent).toBe(text);
    expect(link.getAttribute("href")).toBe(href);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(link.closest("details").querySelector("summary h3").textContent).toBe(question);
  });

  it("only those two answers carry a source", async () => {
    render(await JoinPage(params));
    expect(document.querySelectorAll('[data-testid^="join-faq-source-"]').length).toBe(2);
  });
});
