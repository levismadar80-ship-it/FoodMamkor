/**
 * MEH-4467: the submit gate takes a first product OR a workshop, but the owner's
 * dashboard named only the product, so a host who sells workshops read that she
 * could not send her page. Every dashboard line about that item is drawn here
 * and must name both.
 *
 * Held elsewhere: the end of sign-up (SignupEndNamesTheGate, RegisterSuccessCopyLock),
 * /join step 2 (site-claims/ledger.js), the site chat and the reminder email
 * (tests/test_meh4467_workshop_is_an_offering.py).
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";
import en from "@/messages/en.json";
import api from "@/lib/api";
import ProductsSection from "@/components/ProductsSection";
import ProfileCompletenessCard from "@/components/ProfileCompletenessCard";
import DraftSubmitBanner from "@/components/producer/DraftSubmitBanner";
import { sellsOnlyWorkshops } from "@/lib/submission-gate";

vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const NEW_WORKSHOP = "/producer/dashboard/experiences/new";
const LOCALES = [
  ["he", he, /מוצר/, /סדנה/],
  ["en", en, /product/i, /workshop/i],
];

function draw(ui, locale = "he", messages = he) {
  return render(
    <NextIntlClientProvider locale={locale} messages={messages} onError={() => {}}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe.each(LOCALES)("the first-offering item, %s", (locale, messages, product, workshop) => {
  it.each([
    ["draft checklist", "draft", "product"],
    ["checklist after submission", "approved", "products"],
  ])("%s names a product and a workshop", (_where, status, key) => {
    draw(<ProfileCompletenessCard producer={{ status, products: [] }} />, locale, messages);
    const row = screen.getByTestId(new RegExp(`^completeness-(open|row)-${key}$`));
    expect(row).toHaveTextContent(product);
    expect(row).toHaveTextContent(workshop);
  });

  it("the «what is missing» list names both", () => {
    draw(<DraftSubmitBanner producer={{ status: "draft", products: [] }} />, locale, messages);
    const items = screen.getAllByText(product).map((el) => el.textContent);
    expect(items.some((text) => workshop.test(text))).toBe(true);
  });
});

describe("the empty products card the checklist opens", () => {
  const link = () => screen.queryByRole("link", { name: he.settings.products.empty.workshop_link });

  it("offers a workshop to a business that has neither", async () => {
    api.get.mockResolvedValue({ data: [] });
    draw(<ProductsSection />);
    await screen.findByText(he.settings.products.empty.title);
    expect(link()).toHaveAttribute("href", expect.stringContaining(NEW_WORKSHOP));
  });

  it("does not offer it to a host who already has one", async () => {
    api.get.mockResolvedValue({ data: [] });
    draw(<ProductsSection hasWorkshops />);
    await screen.findByText(he.settings.products.empty.title);
    expect(link()).toBeNull();
  });
});

describe.each(LOCALES)("the workshop tool, %s", (_locale, messages, _product, workshop) => {
  const { quick_links: links, manage_experiences: list } = messages.dashboard.producer;

  it("the tile, the page it opens and the form say «workshop», and the first two are one name", () => {
    expect(list.heading).toBe(links.manage_experiences.title);
    for (const text of [list.heading, list.create_cta, list.empty_title, messages.experiences.new.title]) {
      expect(text).toMatch(/סדנ|workshop/i);
    }
    expect(list.empty_description).toMatch(workshop);
  });
});

describe("sellsOnlyWorkshops", () => {
  it.each([
    ["neither", { products: [] }, false],
    ["a workshop only", { products: [], owner_experiences_count: 1 }, true],
    ["a product only", { products: [{ id: "p" }], owner_experiences_count: 0 }, false],
    ["both", { products: [{ id: "p" }], owner_experiences_count: 2 }, false],
    ["both, products as a count", { products_count: 3, owner_experiences_count: 1 }, false],
    ["no profile yet", null, false],
  ])("%s", (_case, producer, expected) => {
    expect(sellsOnlyWorkshops(producer)).toBe(expected);
  });
});
