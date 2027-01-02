/**
 * MEH-4368 — «סגנון מטבח» in the categories card: shown only for a business
 * saved in «מוצרים מוכנים» or «בישול לפי הזמנה», up to 3 styles, saved on each tap.
 * Real NextIntlClientProvider + he.json, same harness as KashrutKitchenField.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { CategoriesCard } from "@/app/[locale]/producer/dashboard/edit/cards";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn() },
}));

const C = he.dashboard.producer.categories;
const PREPARED = { id: 7, name: "מוצרים מוכנים", slug: "prepared" };
const COOKED = { id: 9, name: "בישול לפי הזמנה", slug: "cooked-to-order" };
const HONEY = { id: 3, name: "דבש", slug: "honey" };

const wrap = (ui) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      {ui}
    </NextIntlClientProvider>,
  );

const pill = (label) => screen.getByRole("button", { name: label });

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: [PREPARED, HONEY] });
  api.put.mockResolvedValue({ data: {} });
});

describe("dashboard: «סגנון מטבח»", () => {
  it("is absent for a business with no «מוצרים מוכנים» category", () => {
    wrap(<CategoriesCard profile={{ categories: [HONEY] }} onSave={() => {}} />);
    expect(screen.queryByTestId("cuisine-styles")).toBeNull();
  });

  it("is absent with no categories at all", () => {
    wrap(<CategoriesCard profile={{ categories: [] }} onSave={() => {}} />);
    expect(screen.queryByTestId("cuisine-styles")).toBeNull();
  });

  it("shows the label, the helper and the eight styles, none pressed", () => {
    wrap(<CategoriesCard profile={{ categories: [PREPARED] }} onSave={() => {}} />);
    expect(screen.getByText(he.filters.sheet.group_cuisine)).toBeInTheDocument();
    expect(screen.getByText(C.cuisine_helper)).toBeInTheDocument();
    const pills = screen.getByTestId("cuisine-styles").querySelectorAll("[aria-pressed]");
    expect([...pills].map((b) => b.textContent)).toEqual(Object.values(he.cuisine.styles));
    expect([...pills].every((b) => b.getAttribute("aria-pressed") === "false")).toBe(true);
  });

  it("is asked of a business in «בישול לפי הזמנה» too (a private chef)", () => {
    wrap(<CategoriesCard profile={{ categories: [COOKED] }} onSave={() => {}} />);
    expect(screen.getByTestId("cuisine-styles")).toBeInTheDocument();
  });

  it.each([
    ["\"מוצרים מוכנים\" → \"בישול לפי הזמנה\" keeps the styles", COOKED, false],
    ["\"מוצרים מוכנים\" → \"דבש\" drops them", HONEY, true],
  ])("a category save: %s", async (_name, next, dropped) => {
    api.get.mockResolvedValue({ data: [PREPARED, COOKED, HONEY] });
    const onSave = vi.fn();
    wrap(<CategoriesCard profile={{ categories: [PREPARED], cuisine_styles: ["asian"] }} onSave={onSave} />);
    // A search lists every category, the unpopular ones included.
    fireEvent.change(screen.getByTestId("category-search"), { target: { value: next.name } });
    fireEvent.click(await screen.findByTestId(`category-chip-${next.id}`));
    fireEvent.click(screen.getByTestId(`category-chip-${PREPARED.id}`));
    fireEvent.click(screen.getByRole("button", { name: C.save_cta }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect("cuisine_styles" in onSave.mock.calls[0][0]).toBe(dropped);
  });

  it("a tap saves the list at once and reports it to the page", async () => {
    const onSave = vi.fn();
    wrap(<CategoriesCard profile={{ categories: [PREPARED], cuisine_styles: ["mizrahi"] }} onSave={onSave} />);
    fireEvent.click(pill(he.cuisine.styles.yemenite));
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith("/producers/me", { cuisine_styles: ["mizrahi", "yemenite"] }),
    );
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ cuisine_styles: ["mizrahi", "yemenite"] }));
    expect(pill(he.cuisine.styles.yemenite).getAttribute("aria-pressed")).toBe("true");
  });

  it("a tap on a picked style removes it, down to an empty list", async () => {
    wrap(<CategoriesCard profile={{ categories: [PREPARED], cuisine_styles: ["asian"] }} onSave={() => {}} />);
    fireEvent.click(pill(he.cuisine.styles.asian));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/producers/me", { cuisine_styles: [] }));
  });

  it("a fourth style is not saved and the limit line says why", () => {
    wrap(
      <CategoriesCard
        profile={{ categories: [PREPARED], cuisine_styles: ["mizrahi", "asian", "italian"] }}
        onSave={() => {}}
      />,
    );
    expect(screen.queryByTestId("cuisine-styles-limit")).toBeNull();
    fireEvent.click(pill(he.cuisine.styles.world));
    expect(api.put).not.toHaveBeenCalled();
    expect(screen.getByTestId("cuisine-styles-limit").textContent).toBe(C.cuisine_limit);
    expect(pill(he.cuisine.styles.world).getAttribute("aria-pressed")).toBe("false");
  });

  it("a failed save puts the old list back", async () => {
    api.put.mockRejectedValueOnce({ response: { data: { detail: "x" } } });
    wrap(<CategoriesCard profile={{ categories: [PREPARED], cuisine_styles: [] }} onSave={() => {}} />);
    fireEvent.click(pill(he.cuisine.styles.italian));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    await waitFor(() => expect(pill(he.cuisine.styles.italian).getAttribute("aria-pressed")).toBe("false"));
  });
});
