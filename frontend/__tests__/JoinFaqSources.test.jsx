import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import he from "../messages/he.json";

/**
 * MEH-4459 (Sapir 08/12, later the same night): an owner wants to see what
 * the site does, not an article. The source links under the Google and
 * ChatGPT answers were dropped; the «?» beside the claim says what we do.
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
vi.mock("@/components/join/OwnerLoginLink", () => ({ default: () => <span data-testid="join-owner-login" /> }));
// MEH-4619: two async server islands that read the API; their own suite
// (JoinRecentAndDemo.test.jsx) covers them.
vi.mock("@/components/join/RecentBusinesses", () => ({ default: () => <section data-testid="join-recent" /> }));
vi.mock("@/components/join/JoinLiveDemo", () => ({ default: () => <section data-testid="join-live-demo" /> }));
vi.mock("@/components/join/JoinTypeLinks", () => ({ default: () => <nav data-testid="join-type-links" /> }));

import JoinPage from "@/app/[locale]/join/page";

const params = { params: Promise.resolve({ locale: "he" }) };

describe("/join FAQ answers explain, they do not cite (MEH-4459)", () => {
  it("no answer links out to an outside article", async () => {
    render(await JoinPage(params));
    const outside = [...document.querySelectorAll("details a[href^='http']")].map((a) => a.getAttribute("href"));
    expect(outside).toEqual([]);
  });

  // Sapir 22/12 («לקצר ולאחד»): the Google and new-site answers, with their
  // «?» tips, left /join; the full FAQ keeps them (BusinessFaqNewSite.test.jsx).
  it("/join keeps the five questions that stop a signup, money first and the exit last", async () => {
    render(await JoinPage(params));
    const titles = screen.getAllByTestId("join-faq-item").map((d) => d.querySelector("summary h3").textContent);
    expect(titles).toEqual([
      he.join.faq.q_cost, he.join.faq.q_integrations, he.join.faq.q_orders, he.join.faq.q_customers, he.join.faq.q_leave,
    ]);
    expect(screen.getByRole("link", { name: he.join.faq.all_link }).getAttribute("href")).toBe("/about/for-businesses");
  });

});
