import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import he from "../messages/he.json";
import en from "../messages/en.json";

/**
 * MEH-3869 — the business FAQs answer «the site is new, will it bring me
 * customers?». Approved word for word by Sapir (25/11, revised the same evening to name the tools; 13/12 the
 * answering sentence first). On /about/for-businesses it follows «visibility»; on /join it is fifth.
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

import ForBusinessesPage from "@/app/[locale]/about/for-businesses/page";
import JoinPage from "@/app/[locale]/join/page";

const params = { params: Promise.resolve({ locale: "he" }) };
const Q = "האתר עוד חדש. זה באמת יביא לי לקוחות?";
const A1 =
  "העמוד עובד בשבילכם מהיום הראשון, גם לפני שהאתר גדול: שולחים לינק אחד במקום לענות על אותן שאלות, ובלוח הבקרה רואים כמה נכנסו וכמה פנו. יש בו את הסיפור, התמונות, המוצרים עם המחירים ואזורי המשלוח, וכפתור שפותח שיחה איתכם, בוואטסאפ, בטלפון או בערוץ שבחרתם. עוזרת AI עונה ללקוחות על שאלות לפי מה שכתוב בעמוד, וכל לקוח בודק לבד אם יש משלוח ליישוב שלו.";
const A2 =
  "יש גם כלים שמביאים מכירות: קבוצות רכישה, אירועים וסדנאות, ומבצעים. לקוחות ששומרים את העסק מקבלים עדכון כשעולה משהו חדש, ויש QR להדפסה וכרטיסים מוכנים לשיתוף ברשתות.";
const A3 =
  "ובזמן שאתם מוכרים, אנחנו עובדות להביא אליכם תנועה. אנחנו בונות איתכם את העמוד, מספרות על כל בית עסק חדש ברשתות שלנו, והעמוד פתוח לחיפוש בגוגל ובצ'אטים כמו ChatGPT. ואם אתם מקבלים הזמנות דרך האתר, לקוחות יכולים להזמין מכם גם מתוך ChatGPT, Claude ו-Gemini. מי שמצטרף עכשיו הוא מהראשונים בתחום שלו.";
const TOOLS = he.pricing.page.tools_link;
const A = `${A1}

${A2}

${A3}`;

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

  it("/about/for-businesses: right after «visibility», three paragraphs, and in the FAQPage JSON-LD", async () => {
    const { container } = render(await ForBusinessesPage(params));
    const qs = [...container.querySelectorAll("details summary span")].map((s) => s.textContent);
    const i = qs.indexOf(Q);
    expect(i).toBeGreaterThan(0);
    expect(qs[i - 1]).toBe(he.about_business.faq.visibility.q);
    const pEls = [...container.querySelectorAll("details")[i].querySelectorAll(":scope p")].filter((p) => !p.parentElement.closest("p"));
    const paras = pEls.map(withoutTip);
    tipFollows(pEls[2]);
    // MEH-4459: the answer ends with the link to the full tool list.
    expect(paras).toEqual([A1, A2, A3, TOOLS]);
    expect(container.querySelector('[data-testid="for-businesses-tools-link"]').getAttribute("href")).toBe("/join/tools");
    const ld = JSON.parse(container.querySelector('script[type="application/ld+json"]').textContent);
    expect(ld.mainEntity.find((e) => e.name === Q)?.acceptedAnswer.text).toBe(A);
  });

  it("/join: fifth question, after cost, licence, no time and integrations, closed on load", async () => {
    render(await JoinPage(params));
    const items = screen.getAllByTestId("join-faq-item");
    const titles = items.map((d) => d.querySelector("summary h3").textContent);
    expect(titles.slice(0, 5)).toEqual([
      he.join.faq.q_cost, he.about_business.faq.license.q, he.join.faq.q_no_time, he.join.faq.q_integrations, Q,
    ]);
    expect(items[4].open).toBe(false);
    expect(withoutTip(items[4].querySelector("p"))).toBe(`${A} ${TOOLS}`);
    tipFollows(items[4].querySelector("p"));
    expect(screen.getByTestId("join-faq-tools-new_site").getAttribute("href")).toBe("/join/tools");
  });
});
