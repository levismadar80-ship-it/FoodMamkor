import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "../messages/he.json";

/**
 * MEH-2827 PR 3 — /recommend and /contact use the standard page title
 * (FinalRecommend / FinalContact), the guides hub drops pure white and its
 * empty ending (FinalGuides), and copy rows 5 + 7 go neutral plural.
 */

vi.mock("@/lib/api", () => ({ default: { post: vi.fn(), get: vi.fn(() => Promise.resolve({ data: [] })) } }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/components/CitySearch", () => ({ default: () => <input aria-label="city" /> }));
vi.mock("@/lib/auth-context", () => ({
  // MEH-3112 prefill hook: a guest here, so the forms open empty as before.
  useOptionalAuth: () => null, useAuth: () => ({ user: null, loading: false }) }));
vi.mock("next-intl/server", () => {
  const make = (ns) => {
    const look = (key) => `${ns}.${key}`.split(".").reduce((o, k) => o?.[k], he);
    const t = (key, vars) => {
      let v = look(key) ?? key;
      for (const [k, val] of Object.entries(vars ?? {})) v = String(v).replace(`{${k}}`, val);
      return v;
    };
    t.rich = t;
    t.raw = look;
    return t;
  };
  return {
    setRequestLocale: () => {},
    getTranslations: async (arg) => make(typeof arg === "string" ? arg : arg?.namespace),
  };
});

import RecommendClient from "@/app/[locale]/recommend/RecommendClient";
import ContactClient from "@/app/[locale]/contact/ContactClient";
import GuidesIndex from "@/app/[locale]/about/for-businesses/guides/page";
import { indexGuideCards } from "@/lib/owner-guides";

const classes = (el) => (el?.getAttribute("class") || "").split(/\s+/);
// MEH-4470: the standard title is PageTitle kind="page"; dark, not green (MEH-3080).
const STANDARD_H1 = ["font-headline-lg", "text-headline-lg", "text-text", "font-bold", "text-start"];

function inIntl(node) {
  return render(<NextIntlClientProvider locale="he" messages={he}>{node}</NextIntlClientProvider>);
}

describe("standard page title (FinalRecommend / FinalContact)", () => {
  for (const [name, Comp] of [["/recommend", RecommendClient], ["/contact", ContactClient]]) {
    it(`${name}: h1 uses the standard title classes, start-aligned, and so does its subtitle`, () => {
      const { container } = inIntl(<Comp />);
      const h1 = container.querySelector("h1");
      expect(classes(h1)).toEqual(expect.arrayContaining(STANDARD_H1));
      expect(classes(h1)).not.toContain("text-5xl");
      expect(classes(h1)).not.toContain("text-center");
      const sub = h1.nextElementSibling?.tagName === "P" ? h1.nextElementSibling : h1.parentElement.querySelector("p");
      expect(classes(sub)).toContain("text-start");
    });
  }
});

describe("/about/for-businesses/guides (FinalGuides)", () => {
  it("guides are plain rows, the question line closes the page in a band, no full-screen min height", async () => {
    const { container } = render(await GuidesIndex({ params: Promise.resolve({ locale: "he" }) }));
    const cards = container.querySelectorAll("ul a");
    expect(cards.length).toBeGreaterThan(0);
    for (const a of cards) {
      // MEH-4467: rows, not a stack of boxes.
      expect(classes(a)).not.toContain("border");
      expect(classes(a)).not.toContain("bg-surface-card");
    }
    const end = container.querySelector("footer");
    expect(classes(end)).toEqual(expect.arrayContaining(["bg-background-alt"]));
    expect(classes(container.querySelector("section"))).not.toContain("min-h-svh");
    expect(classes(container.querySelector("section"))).not.toContain("min-h-screen");
  });

  it("each card opens its own page, the /join explainers included", async () => {
    render(await GuidesIndex({ params: Promise.resolve({ locale: "he" }) }));
    const hrefs = screen
      .getAllByRole("list")
      .flatMap((list) => within(list).getAllByRole("link"))
      .map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(indexGuideCards().flatMap((g) => g.cards.map((c) => c.href)));
    expect(hrefs).toContain("/join/orders");
  });
});

describe("copy rows 5 + 7 (neutral plural, Sapir verbatim 08/11)", () => {
  it("nav.footer.cta_pitch", () => expect(he.nav.footer.cta_pitch).toBe("יש לכם עסק מזון מקומי?"));
  it("account.sheet.biz_cta", () => expect(he.account.sheet.biz_cta).toBe("יש לכם בית עסק?"));
  it("locks the signed-in mobile business row per role", () => {
    expect(he.account.sheet.add_business).toBe("הוספת בית עסק");
    expect(he.account.sheet.join_status).toBe("סטטוס ההצטרפות");
    expect(he.sweep_tail.event_new.crumb_dashboard).toBe("ניהול העסק");
  });
});
