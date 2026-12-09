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
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import fs from "node:fs";
import path from "node:path";
import he from "../messages/he.json";
import en from "../messages/en.json";
import OwnerGuidesCard from "@/components/producer/OwnerGuidesCard";
import { BUSINESS_GUIDES, dashboardGuideRows, guidePath, PHOTO_GUIDE_PATH, REVIEWS_GUIDE_PATH } from "@/lib/owner-guides";
import { ORDERS_GUIDE_PATH } from "@/lib/orders-guide";
import { GROUP_BUYS_GUIDE_PATH, RESCUE_GUIDE_PATH } from "@/lib/tool-guides";
import { rootClientMessages, routeScopedMessages } from "@/lib/client-messages";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));

const ROOT = path.resolve(__dirname, "..");
const wrap = (node) => render(<NextIntlClientProvider locale="he" messages={he} onError={() => {}}>{node}</NextIntlClientProvider>);

afterEach(() => vi.unstubAllEnvs());

describe("OwnerGuidesCard", () => {
  it("a business sees fourteen guides, each linking to its page, in task order", () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "true");
    wrap(<OwnerGuidesCard />);
    const links = screen.getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      PHOTO_GUIDE_PATH,
      guidePath("business-story"),
      ORDERS_GUIDE_PATH,
      guidePath("delivery-days"),
      RESCUE_GUIDE_PATH,
      GROUP_BUYS_GUIDE_PATH,
      guidePath("getting-paid"),
      guidePath("events-workshops"),
      guidePath("customer-messages"),
      guidePath("whatsapp-replies"),
      REVIEWS_GUIDE_PATH,
      guidePath("product-pricing"),
      guidePath("getting-found"),
      guidePath("seasonal-calendar"),
    ]);
    expect(links[0].textContent).toContain(he.dashboard.producer.guides.rows.product_photography);
    expect(links[3].textContent).toContain(he.dashboard.producer.guides.rows.delivery_days);
    expect(links[4].textContent).toContain(he.dashboard.producer.guides.rows.rescue);
    expect(links[5].textContent).toContain(he.dashboard.producer.guides.rows.group_buys);
    // MEH-4423: getting paid after the tools that take money, then workshops and events.
    expect(links[6].textContent).toContain(he.dashboard.producer.guides.rows.getting_paid);
    expect(links[7].textContent).toContain(he.dashboard.producer.guides.rows.events_workshops);
    expect(links[9].textContent).toContain(he.dashboard.producer.guides.rows.whatsapp_replies);
    expect(links[10].textContent).toContain(he.dashboard.producer.guides.rows.asking_for_reviews);
    expect(links[13].textContent).toContain(he.dashboard.producer.guides.rows.seasonal_calendar);
  });

  it("bags flag off: no surprise-bags guide, the group-buys guide stays", () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "false");
    wrap(<OwnerGuidesCard />);
    const hrefs = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(hrefs).toHaveLength(13);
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
    he.dashboard.producer.guides.minutes.replace("{minutes}", "3"),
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
