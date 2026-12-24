// @vitest-environment jsdom
/**
 * docs/DESIGN.md «A load error offers «נסו שוב»»: on every one of these
 * screens the first read fails, one tap on «נסו שוב» reads again, and the
 * error is gone once the second read answers.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";
import api from "@/lib/api";
import { BusinessNameCard } from "@/app/[locale]/producer/dashboard/edit/cards/BusinessNameCard";
import { CategoriesCard } from "@/app/[locale]/producer/dashboard/edit/cards/CategoriesCard";
import { VideoCard } from "@/app/[locale]/producer/dashboard/edit/cards/VideoCard";
import CatalogSync from "@/components/CatalogSync";
import OptionGroupsPanel from "@/components/dashboard/options/OptionGroupsPanel";
import ProductOptionGroupsField from "@/components/dashboard/options/ProductOptionGroupsField";
import OrderCustomerMessagesCard from "@/components/dashboard/orders/OrderCustomerMessagesCard";
import OrderDaySheet from "@/components/dashboard/orders/OrderDaySheet";
import OrderHistory from "@/components/dashboard/orders/OrderHistory";
import OrderProductsCard from "@/components/dashboard/orders/OrderProductsCard";
import RegistrationsList from "@/components/RegistrationsList";
import RescueList from "@/components/rescue/RescueList";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: { id: "u1", role: "producer", producer_id: "p1" }, loading: false }) }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...rest }) => <a href={href} {...rest}>{children}</a>,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/",
}));

const RETRY = he.error.retry;
const show = (ui) => render(<NextIntlClientProvider locale="he" messages={he}>{ui}</NextIntlClientProvider>);
const none = () => {};

/** name → [screen, error test id, what opens it] */
const SCREENS = {
  "sign-ups of an event": [<RegistrationsList key="a" kind="events" itemId="e1" count={2} />, "registrations-load-error", (root) => {
    root.querySelector("details").open = true; // fires «toggle» itself
  }],
  "order history": [<OrderHistory key="b" orderId="o1" open panelId="h" />, "order-history-load-error"],
  "messages to customers": [<OrderCustomerMessagesCard key="c" />, "customer-messages-load-error", (root) => fireEvent.click(root.querySelector("[aria-expanded]"))],
  "products open for ordering": [<OrderProductsCard key="d" setUp initial={null} onChange={none} onError={none} draft={null} />, "order-products-load-error"],
  "connected lists": [<CatalogSync key="e" onChanged={none} />, "catalog-load-error"],
  "add-on groups": [<OptionGroupsPanel key="f" products={[]} onProductsChange={none} />, "option-groups-load-error", () => fireEvent.click(screen.getByTestId("option-groups-open"))],
  "add-ons of a product": [<ProductOptionGroupsField key="g" productId="x1" linked={[]} onChange={none} />, "product-option-groups-load-error"],
  "business name requests": [<BusinessNameCard key="h" profile={{ name: "משק" }} />, "name-change-load-error"],
  "categories": [<CategoriesCard key="i" profile={{ categories: [] }} onSaved={none} />, "categories-load-error"],
  "video": [<VideoCard key="j" />, "video-load-error"],
  "rescue bags": [<RescueList key="k" />, "rescue-list-error"],
};

describe("a load error offers «נסו שוב», and it works", () => {
  beforeEach(() => {
    vi.mocked(api.get).mockReset();
  });

  it.each(Object.entries(SCREENS))("%s", async (_name, [ui, testId, open]) => {
    vi.mocked(api.get).mockRejectedValue(new Error("down"));
    const { container } = show(ui);
    open?.(container);
    const box = await screen.findByTestId(testId);
    const retry = screen.getByTestId(`${testId}-retry`);
    expect(box.contains(retry)).toBe(true);
    expect(retry.textContent).toBe(RETRY);

    const before = vi.mocked(api.get).mock.calls.length;
    vi.mocked(api.get).mockResolvedValue({ data: [] });
    fireEvent.click(retry);
    await waitFor(() => expect(screen.queryByTestId(testId)).toBeNull());
    expect(vi.mocked(api.get).mock.calls.length).toBeGreaterThan(before);
  });

  it("the day sheet's packing list asks its page to read again", () => {
    const onPackRetry = vi.fn();
    show(<OrderDaySheet groups={{ pickups: [], deliveries: [] }} packLines={null} packFailed onPackRetry={onPackRetry} />);
    const retry = screen.getByTestId("order-day-pack-error-retry");
    // On paper the button means nothing.
    expect(retry.className).toContain("print:hidden");
    fireEvent.click(retry);
    expect(onPackRetry).toHaveBeenCalledTimes(1);
  });
});
