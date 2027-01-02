/**
 * Owner guides in the dashboard (29/11/2026, Sapir chose placement A; Refs
 * MEH-3429): the guide one tap from where the owner acts, and a «מדריכים»
 * group on the tools tab.
 *
 * Cells (5-state rule): the group has no 0/1 state (a fixed list); it is
 * 11 rows for a business (10 with the bags flag off), 4 for an organizer (no orders, pricing, getting-found
 * or holiday guide: an organizer has none of those tools). No reveal.
 * 1/12/2026: pricing, getting found and the holiday calendar joined.
 * 3/12/2026 (MEH-4203): pickup points and delivery days, right after orders.
 * 4/12/2026 (MEH-4316): the bags and group-buys /join pages, after delivery days.
 *
 * DISCRIMINATION: against origin/staging every case fails — there is no
 * OwnerGuidesCard and no asking-for-reviews page. The two inline links (images
 * card, request-review card) are held in EditTabImagesCard.test.jsx and
 * RequestReviewCard.test.jsx.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import fs from "node:fs";
import path from "node:path";
import he from "../messages/he.json";
import en from "../messages/en.json";
import OwnerGuidesCard from "@/components/producer/OwnerGuidesCard";
import { BUSINESS_GUIDES, GUIDE_GROUPS, indexGuideCards, dashboardGuideRows, guidePath, PHOTO_GUIDE_PATH, REVIEWS_GUIDE_PATH } from "@/lib/owner-guides";
import { ORDERS_GUIDE_PATH } from "@/lib/orders-guide";
import { GROUP_BUYS_GUIDE_PATH, RESCUE_GUIDE_PATH } from "@/lib/tool-guides";
import { rootClientMessages, routeScopedMessages } from "@/lib/client-messages";
import { heFmt } from "./helpers/he-format";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));

const ROOT = path.resolve(__dirname, "..");
const wrap = (node) => render(<NextIntlClientProvider locale="he" messages={he} onError={() => {}}>{node}</NextIntlClientProvider>);

afterEach(() => vi.unstubAllEnvs());

describe("OwnerGuidesCard", () => {
  it("a business sees fifteen guides in four groups, each linking to its page", () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "true");
    wrap(<OwnerGuidesCard />);
    const links = screen.getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      // «העמוד שלכם»
      guidePath("business-story"),
      PHOTO_GUIDE_PATH,
      guidePath("product-pricing"),
      // «לקוחות חדשים»
      guidePath("getting-found"),
      guidePath("self-check"),
      REVIEWS_GUIDE_PATH,
      guidePath("seasonal-calendar"),
      // «הזמנות ותשלום»
      ORDERS_GUIDE_PATH,
      guidePath("customer-messages"),
      guidePath("whatsapp-replies"),
      guidePath("delivery-days"),
      guidePath("getting-paid"),
      // «עוד דרכים למכור»
      guidePath("events-workshops"),
      GROUP_BUYS_GUIDE_PATH,
      RESCUE_GUIDE_PATH,
    ]);
    // Each group carries its approved heading, in order, with its own rows.
    const G = he.dashboard.producer.guides.groups;
    const order = ["your_page", "new_customers", "orders_payment", "more_ways"];
    expect(order.map((k) => G[k])).toEqual(["מתחילים כאן", "לקוחות חדשים", "הזמנות ותשלום", "עוד דרכים למכור"]);
    const sizes = [3, 4, 5, 3];
    order.forEach((k, i) => {
      const group = screen.getByTestId(`owner-guides-group-${k}`);
      expect(group.textContent).toContain(G[k]);
      expect(within(group).getAllByRole("link")).toHaveLength(sizes[i]);
    });
    expect(screen.getByTestId("owner-guide-self_check").textContent).toContain("איפה אתם מופיעים");
  });

  it("bags flag off: no surprise-bags guide, the group-buys guide stays", () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "false");
    wrap(<OwnerGuidesCard />);
    const hrefs = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(hrefs).toHaveLength(14);
    expect(hrefs).not.toContain(RESCUE_GUIDE_PATH);
    expect(hrefs).toContain(GROUP_BUYS_GUIDE_PATH);
  });

  it("an organizer gets no guide for a tool it lacks (orders, pricing, share/Google, holiday reminder)", () => {
    wrap(<OwnerGuidesCard isOrganizer />);
    const hrefs = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
    // MEH-4405: organizers answer on WhatsApp too, so they get that guide.
    // MEH-4423: organizers publish events, so they get that guide; they take no payments.
    expect(hrefs).toHaveLength(6);
    expect(hrefs).toContain(guidePath("whatsapp-replies"));
    expect(hrefs).toContain(guidePath("events-workshops"));
    expect(hrefs).not.toContain(guidePath("getting-paid"));
    expect(hrefs).not.toContain(guidePath("getting-found"));
    expect(hrefs).not.toContain(guidePath("self-check"));
    expect(hrefs).not.toContain(guidePath("seasonal-calendar"));
    expect(hrefs).not.toContain(guidePath("product-pricing"));
    expect(hrefs).not.toContain(ORDERS_GUIDE_PATH);
    expect(hrefs).not.toContain(guidePath("delivery-days"));
    expect(hrefs).not.toContain(GROUP_BUYS_GUIDE_PATH);
  });
});

// The dashboard ships only the root + route-scoped namespaces; `guides.*` is
// server-only. Found by the 29/11 screenshot: the reading time printed its key.
it("renders every string from the messages the dashboard actually ships", () => {
  const shipped = { ...rootClientMessages(he), ...routeScopedMessages(he) };
  const missing = [];
  render(
    <NextIntlClientProvider locale="he" messages={shipped} onError={(e) => missing.push(e.message)}>
      <OwnerGuidesCard />
    </NextIntlClientProvider>,
  );
  expect(missing).toEqual([]);
  expect(screen.getByTestId("owner-guide-asking_for_reviews").textContent).toContain(
    heFmt(he.dashboard.producer.guides.minutes, { minutes: "2" }),
  );
});

describe("every guide the dashboard links is a real page with copy in both languages", () => {
  it.each(BUSINESS_GUIDES.map((g) => [g.slug, g.nsKey, g.cardKey]))("%s", (slug, nsKey, cardKey) => {
    const page = path.join(ROOT, "app/[locale]/about/for-businesses/guides", slug, "page.js");
    expect(fs.existsSync(page)).toBe(true);
    for (const msgs of [he, en]) {
      expect(msgs.guides[nsKey].title).toBeTruthy();
      expect(msgs.guides[nsKey].preview).toBeTruthy();
      // The index card text resolves (a cardKey naming a deleted key would render the raw key).
      expect(cardKey.split(".").reduce((o, k) => o?.[k], msgs.guides)).toBeTruthy();
      expect(msgs.dashboard.producer.guides.rows[nsKey]).toBeTruthy();
    }
  });

  it("each dashboard row has a label in both languages", () => {
    for (const row of dashboardGuideRows()) {
      expect(he.dashboard.producer.guides.rows[row.key]).toBeTruthy();
      expect(en.dashboard.producer.guides.rows[row.key]).toBeTruthy();
    }
  });
});

// 8/12/2026: the guides index and the dashboard card share four groups. A new
// guide that no group lists would vanish from both pages; one listed twice
// would show twice.
describe("guide groups", () => {
  it("every article is in exactly one index group, and every group key is a real guide", () => {
    const articles = new Set(BUSINESS_GUIDES.map((g) => guidePath(g.slug)));
    const listed = indexGuideCards().flatMap((g) => g.cards.map((c) => c.href)).filter((h) => articles.has(h));
    expect([...listed].sort()).toEqual([...articles].sort());
    expect(new Set(listed).size).toBe(listed.length);
    const known = new Set([...BUSINESS_GUIDES.map((g) => g.nsKey), "orders", "rescue", "group_buys"]);
    const keys = GUIDE_GROUPS.flatMap((g) => g.items);
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of keys) expect(known.has(k), k).toBe(true);
  });

  it("each group has its heading in both languages", () => {
    for (const group of GUIDE_GROUPS) {
      expect(he.dashboard.producer.guides.groups[group.key], group.key).toBeTruthy();
      expect(en.dashboard.producer.guides.groups[group.key], group.key).toBeTruthy();
    }
  });
});
