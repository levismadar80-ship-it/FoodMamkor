// MEH-3816 — «הוספת הזמנה» is a compact form: the products open for ordering
// with their steppers, not the whole public business page.
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: { producer_id: "7e57a6f0-0000-4000-8000-000000000007" }, loading: false }),
  useOptionalAuth: () => null,
}));
vi.mock("@/i18n/navigation", () => ({
  // eslint-disable-next-line design-system/no-html-anchor -- a test double of the router Link
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/producer/dashboard/orders/new",
}));

import api from "@/lib/api";
import ManualOrderClient from "@/app/[locale]/producer/dashboard/orders/new/ManualOrderClient";

const PRODUCER = "7e57a6f0-0000-4000-8000-000000000007";
const BREAD = "0a000000-0000-4000-8000-00000000000a";
const JAM = "0b000000-0000-4000-8000-00000000000b";
const MENU_ROW = {
  id: BREAD, name: "חלה", image_url: null, price_min_agorot: 2800, price_max_agorot: 2800,
  price_unit: "unit", price_is_estimate: false, in_stock: true, contains_alcohol: false,
};
const SLOT = { start: "2026-11-20T08:00:00Z", end: "2026-11-20T09:00:00Z", fulfilment: "pickup", alcohol_ok: true };
const MENU = {
  producer_id: PRODUCER, min_order_agorot: null, cancel_cutoff_hours: 12, lead_time_hours: 24,
  business_id_number: "", products: [MENU_ROW], slots: [SLOT],
};
const PRODUCER_PAGE = {
  id: PRODUCER, name: "מאפיית בדיקה", slug: "test-bakery", takes_site_orders: true, whatsapp: "0501234567",
  products: [
    { id: BREAD, name: "חלה", price_min: 28, price_max: 28 },
    { id: JAM, name: "ריבה", price_min: 20, price_max: 20 }, // not open for ordering
  ],
};
const t = he.dashboard.producer.orders;

const page = () =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <ManualOrderClient />
    </NextIntlClientProvider>,
  );

describe("ManualOrderClient (MEH-3816)", () => {
  beforeEach(() => {
    vi.mocked(api.get).mockReset();
    vi.mocked(api.get).mockImplementation(async (url) => ({
      data: url === `/producers/${PRODUCER}` ? PRODUCER_PAGE : MENU,
    }));
  });

  it("opens on the title and the products open for ordering, nothing of the public page", async () => {
    page();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(t.manual_add);
    const rows = await screen.findAllByTestId("manual-product");
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("חלה");
    expect(screen.queryByText("ריבה")).toBeNull();
    expect(screen.queryByTestId("product-row")).toBeNull();
    expect(screen.getByTestId("free-lines")).toBeTruthy();
  });

  it("«נסו שוב» on a failed line keeps what she already picked", async () => {
    // The line above and the form each read the menu: only the line's read fails.
    let menuReads = 0;
    vi.mocked(api.get).mockImplementation(async (url) => {
      if (url === `/producers/${PRODUCER}`) return { data: PRODUCER_PAGE };
      menuReads += 1;
      if (menuReads === 1) throw new Error("down");
      return { data: MENU };
    });
    page();
    fireEvent.click(await screen.findByTestId("order-add"));
    expect(await screen.findByTestId("order-bar-open")).toBeTruthy();
    fireEvent.click(screen.getByTestId("order-preview-retry"));
    await waitFor(() => expect(screen.queryByTestId("order-preview-retry")).toBeNull());
    expect(screen.getByTestId("order-bar-open")).toBeTruthy();
  });

  it("«נסו שוב» after both reads failed brings the products", async () => {
    vi.mocked(api.get).mockRejectedValue(new Error("down"));
    page();
    const retry = await screen.findByTestId("order-preview-retry");
    vi.mocked(api.get).mockImplementation(async (url) => ({ data: url === `/producers/${PRODUCER}` ? PRODUCER_PAGE : MENU }));
    fireEvent.click(retry);
    expect(await screen.findAllByTestId("manual-product")).toHaveLength(1);
  });

  it("MEH-4467: a product priced only in its sizes shows «מ-» and the lowest price", async () => {
    const variants = [{ id: "s", name: "קטן", price_agorot: 2200, in_stock: true }, { id: "l", name: "גדול", price_agorot: 3800, in_stock: true }];
    vi.mocked(api.get).mockImplementation(async (url) => ({
      data: url === `/producers/${PRODUCER}`
        ? { ...PRODUCER_PAGE, products: [{ id: BREAD, name: "חלה", price_min: null, price_max: null, variants }] }
        : MENU,
    }));
    page();
    expect((await screen.findByTestId("manual-product")).textContent).toMatch(/מ-22\s₪/);
  });

  it("«הוספה» brings the order bar, without the business's own contact circle", async () => {
    page();
    fireEvent.click(await screen.findByTestId("order-add"));
    expect(await screen.findByTestId("order-bar-open")).toBeTruthy();
    expect(screen.queryByTestId("order-bar-contact")).toBeNull();
  });

  it("no product open for ordering → the missing-step line, and no list", async () => {
    vi.mocked(api.get).mockImplementation(async (url) => ({
      data: url === `/producers/${PRODUCER}` ? PRODUCER_PAGE : { ...MENU, products: [] },
    }));
    page();
    const line = await screen.findByTestId("order-preview-missing");
    expect(line.getAttribute("data-step")).toBe("no_products");
    expect(screen.queryByTestId("manual-products")).toBeNull();
  });

  it("a failed menu read → the «failed» line, and no form for a line that could not be sent", async () => {
    vi.mocked(api.get).mockImplementation(async (url) => {
      if (url === `/producers/${PRODUCER}`) return { data: PRODUCER_PAGE };
      throw new Error("menu read failed");
    });
    page();
    const line = await screen.findByTestId("order-preview-missing");
    expect(line.getAttribute("data-step")).toBe("failed");
    expect(screen.queryByTestId("free-lines")).toBeNull();
    expect(screen.queryByTestId("manual-products")).toBeNull();
  });
});
