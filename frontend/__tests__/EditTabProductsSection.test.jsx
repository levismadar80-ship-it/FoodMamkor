/**
 * MEH-999 follow-up — ProductsSection mounted in the edit tab.
 *
 * Renders the COMPONENT directly (not ProducerDashboardEditPage — the full-page
 * mount hangs the vitest runner; see EditTabCategoriesCard.test.jsx) under the
 * REAL NextIntlClientProvider + he.json, so `settings.products.*` resolves and
 * the mount-fetch effect settles.
 *
 * Locked behavior under test:
 *   - the section renders its heading (the card is reachable in the edit tab)
 *   - empty products → the section's own empty-state copy shows
 *   - a product from GET /producers/me/products renders in the list with its
 *     edit + delete controls (CRUD affordances present)
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import ProductsSection from "@/components/ProductsSection";
import { shownText } from "./helpers/shown-text";

// MEH-4281: the reach line reads its own API under AuthProvider; its own test is AlertReachLine.test.jsx.
vi.mock("@/components/producer/AlertReachLine", () => ({ default: () => null }));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const P = he.settings.products;

function renderSection() {
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <ProductsSection />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("Edit-tab ProductsSection (MEH-999 mount)", () => {
  it("renders the section heading + empty-state copy when there are no products", async () => {
    api.get.mockResolvedValue({ data: [] });
    renderSection();

    // Heading proves the card is reachable/rendered in the edit tab.
    expect(await screen.findByText(P.section_heading)).toBeInTheDocument();
    // Section's own empty-state copy (AC: "עוד לא הוספת מוצרים"-equivalent).
    expect(screen.getByText(P.empty.title)).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith("/producers/me/products");
  });

  it("renders a fetched product with its edit + delete controls", async () => {
    api.get.mockResolvedValue({
      data: [
        {
          id: 7,
          name: "לחם מחמצת",
          price_min: 18,
          price_max: 24,
          image_url: null,
        },
      ],
    });
    renderSection();

    expect(await screen.findByText("לחם מחמצת")).toBeInTheDocument();
    // Per-row CRUD affordances present (aria templates from settings.products.card).
    expect(
      screen.getByRole("button", { name: P.card.edit_aria_template.replace("{name}", "לחם מחמצת") }),
    ).toBeInTheDocument();
    // MEH-4821: «עריכה» and «מחיקה» sit in the row's ⋮, and «שכפול» between them (MEH-4467).
    fireEvent.click(screen.getByRole("button", { name: he.dashboard.producer.questions.menu_aria.replace("{item}", "לחם מחמצת") }));
    expect(screen.getAllByRole("menuitem").map((el) => el.textContent)).toEqual([he.dashboard.producer.nav.edit, he.dashboard.producer.manage_events.action_duplicate, P.delete_confirm.confirm]);
    // Empty-state copy must NOT show when a product exists.
    expect(screen.queryByText(P.empty.title)).not.toBeInTheDocument();
  });

  // MEH-1239: the new-product form guides the owner with example placeholders +
  // a price-pair hint (Wolt/Shopify pattern) — copy only, no behavior change.
  it("new-product form shows example placeholders + the price hint", async () => {
    api.get.mockResolvedValue({ data: [] });
    renderSection();
    await screen.findByText(P.section_heading);

    // Open the add form via the empty-state CTA.
    fireEvent.click(screen.getByText(P.empty.cta));

    const F = P.form;
    expect(screen.getByPlaceholderText(F.name_placeholder)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(F.description_placeholder)).toBeInTheDocument();
    expect(screen.getByText(shownText(F.price_hint))).toBeInTheDocument();
  });
});
