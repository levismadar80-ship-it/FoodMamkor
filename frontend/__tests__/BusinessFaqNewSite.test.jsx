import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import he from "../messages/he.json";
import en from "../messages/en.json";

/**
 * MEH-3869 — the business FAQs answer «will it really bring me
 * customers?». Approved word for word by Sapir (25/11, revised the same evening to name the tools; 13/12 the
 * answering sentence first; 9/12-approved short version swapped in 14/12, MEH-4467; 24/12 «the site is new» dropped, MEH-4574). On /about/for-businesses it follows «visibility»; on /join it is fifth.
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

import ForBusinessesPage from "@/app/[locale]/about/for-businesses/page";
import JoinPage from "@/app/[locale]/join/page";

const params = { params: Promise.resolve({ locale: "he" }) };
const Q = "זה באמת יביא לי לקוחות?";
const A =
  "לקוחות אי אפשר להבטיח מראש. מה שמקבלים מהיום הראשון: הסיפור, התמונות, המוצרים והמחירים במקום אחד, וקישור אחד לשלוח במקום לענות על אותן שאלות. אם אתם מסכימים, נספר עליכם באינסטגרם ובפייסבוק של מהמקור. החנות שלכם פתוחה לחיפוש בגוגל ובצ'אטים כמו ChatGPT. בלוח הבקרה רואים כמה נכנסו אליה וכמה פנו אליכם.";
const TOOLS = he.pricing.page.tools_link;

// MEH-4459: the «?» after «ChatGPT» is a widget inside the answer; compare
// the answer's own text without it, and check it sits right after the phrase.
const withoutTip = (el) => {
  const copy = el.cloneNode(true);
  copy.querySelectorAll('[data-testid="join-feature-tip-button"], [data-testid="join-feature-tip-region"]').forEach((n) => n.remove());
  return copy.textContent;
};
const tipFollows = (el) => {
  const btn = el.querySelector('[data-testid="join-feature-tip-button"]');
  expect(btn).toBeTruthy();
  const before = el.textContent.split(btn.closest("span").textContent)[0];
  expect(before.endsWith(he.about_business.faq.chatgpt_tip_after)).toBe(true);
};

describe("business FAQ: «will it bring me customers?» (MEH-3869)", () => {
  it("carries the approved Hebrew copy once, with an English mirror", () => {
    expect(he.about_business.faq.new_site).toEqual({ q: Q, a: A });
    // /join reads it from about_business.faq (one owner), so join.faq has no copy.
    expect(he.join.faq.q_new_site).toBeUndefined();
    expect(en.about_business.faq.new_site.q).toBeTruthy();
    expect(en.about_business.faq.new_site.a).toBeTruthy();
  });

  it("/about/for-businesses: right after «visibility», one short paragraph, and in the FAQPage JSON-LD", async () => {
    const { container } = render(await ForBusinessesPage(params));
    const qs = [...container.querySelectorAll("details summary span")].map((s) => s.textContent);
    const i = qs.indexOf(Q);
    expect(i).toBeGreaterThan(0);
    expect(qs[i - 1]).toBe(he.about_business.faq.visibility.q);
    const pEls = [...container.querySelectorAll("details")[i].querySelectorAll(":scope p")].filter((p) => !p.parentElement.closest("p"));
    const paras = pEls.map(withoutTip);
    tipFollows(pEls[0]);
    // MEH-4459: the answer ends with the link to the full tool list.
    expect(paras).toEqual([A, TOOLS]);
    expect(container.querySelector('[data-testid="for-businesses-tools-link"]').getAttribute("href")).toBe("/join/tools");
    const ld = JSON.parse(container.querySelector('script[type="application/ld+json"]').textContent);
    expect(ld.mainEntity.find((e) => e.name === Q)?.acceptedAnswer.text).toBe(A);
  });

  // Sapir 22/12 («לקצר ולאחד», /join was 9.4 phone screens): the question is
  // answered on the full FAQ only, one tap away through «לכל השאלות».
  it("/join leaves it to the full FAQ and links there", async () => {
    render(await JoinPage(params));
    const titles = screen.getAllByTestId("join-faq-item").map((d) => d.querySelector("summary h3").textContent);
    expect(titles).not.toContain(Q);
    expect(titles).toContain(he.join.faq.q_cost); // control: the FAQ rendered
    expect(screen.getByRole("link", { name: he.join.faq.all_link }).getAttribute("href")).toBe("/about/for-businesses");
  });
});
