/**
 * MEH-4467: on «עריכה», a host whose workshop already counts as her offering is
 * not told that products are «חובה», and the «next step» dot moves on. A
 * business with neither still sees both.
 *
 * REUSES: __tests__/EditHubNav.test.jsx (page harness).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import EditPage from "@/app/[locale]/producer/dashboard/edit/page";

vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn() },
}));
const authStub = { user: { id: 1, role: "producer" }, loading: false };
vi.mock("@/lib/auth-context", () => ({ useAuth: () => authStub }));
const routerStub = { push: vi.fn(), replace: vi.fn() };
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => routerStub,
  usePathname: () => "/producer/dashboard/edit",
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => ({ get: (k) => (k === "group" ? "products" : null) }),
}));
vi.mock("@/components/ProductsSection", () => ({ 
  default: ({ hasWorkshops }) => <p data-testid="products-section">{String(hasWorkshops)}</p>,
}));

const PROFILE = {
  id: 1,
  name: "הסטודיו של נעמה",
  images: ["https://res.cloudinary.com/x/a.jpg"],
  categories: [{ id: 2, name: "לחמים" }],
  description: "סדנאות אפייה בשאור בסטודיו קטן בפרדס חנה",
  products: [],
  has_physical_location: true,
  city: "פרדס חנה",
  custom_questions: [],
  kashrut_badges: [],
  phone: "0500000000",
  primary_contact_method: "whatsapp",
};
const tHub = he.dashboard.producer.edit_accordion;

async function openProducts(profile) {
  api.get.mockImplementation((url) =>
    Promise.resolve({ data: url === "/producers/me" ? { ...PROFILE, ...profile } : [] }),
  );
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <EditPage />
    </NextIntlClientProvider>,
  );
  return screen.findByTestId("accordion-products");
}

beforeEach(() => {
  vi.clearAllMocks();
  window.location.hash = "";
});

describe("the products card on «עריכה»", () => {
  it.each([
    ["neither", { owner_experiences_count: 0 }, tHub.chip_required, 1],
    ["a workshop and no product", { owner_experiences_count: 1 }, tHub.chip_optional, 0],
    ["a workshop and one product", { owner_experiences_count: 1, products: [{ id: "p" }] }, tHub.chip_optional, 1],
  ])("%s", async (_case, profile, chip, dots) => {
    const card = await openProducts(profile);
    expect(screen.getByTestId("section-chip-products")).toHaveTextContent(chip);
    expect(within(card).queryAllByRole("img")).toHaveLength(dots);
    // The card's own «add a workshop» link depends on this.
    fireEvent.click(card);
    expect(await screen.findByTestId("products-section")).toHaveTextContent(String(profile.owner_experiences_count > 0));
  });
});
