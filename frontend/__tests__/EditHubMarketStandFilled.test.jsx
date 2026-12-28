import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import EditPage from "@/app/[locale]/producer/dashboard/edit/page";

// MEH-4423 (review F4): a stand-only business (no place, no delivery, no
// partner store, «דוכן בשוק» ticked) answered the «משלוחים ואיסוף» card. The
// hub tile counted it as unanswered and the card's summary read «עוד לא הוגדר».

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: { id: 1, role: "producer" }, loading: false }) }));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/producer/dashboard/edit",
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => ({ get: () => null }) }));
vi.mock("@/components/ProductsSection", () => ({ default: () => null }));

const STAND = { id: 7, kind: "market_stand", is_primary: false, label: "שוק האיכרים", city: "חיפה", opening_hours: "" };
const BASE = {
  id: 1, name: "גבינות השוק", images: [], categories: [], products: [], city: "חיפה",
  custom_questions: [], kashrut_badges: [], phone: "", primary_contact_method: "whatsapp",
  has_physical_location: false, offers_delivery: false, partner_stores: [], locations: [STAND],
};
const progress = (done, total) =>
  he.dashboard.producer.edit_accordion.hub_progress.replace("{done}", done).replace("{total}", total);

function mountWith(profile) {
  api.get.mockImplementation((url) => {
    if (url === "/producers/me") return Promise.resolve({ data: profile });
    if (url === "/producers/me/locations") return Promise.resolve({ data: profile.locations });
    return Promise.resolve({ data: [] });
  });
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <EditPage />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => vi.clearAllMocks());

describe("«דוכן בשוק» answers the delivery card (MEH-4423)", () => {
  it("control: nothing ticked → the location tile counts the delivery card as open", async () => {
    mountWith({ ...BASE, sells_at_markets: false });
    expect(await screen.findByTestId("hub-card-location")).toHaveTextContent(progress(0, 2));
  });

  it("stand-only → the delivery card counts as filled", async () => {
    mountWith({ ...BASE, sells_at_markets: true });
    expect(await screen.findByTestId("hub-card-location")).toHaveTextContent(progress(1, 2));
  });

  it("stand-only → the card's summary names the stand, not «עוד לא הוגדר»", async () => {
    mountWith({ ...BASE, sells_at_markets: true });
    fireEvent.click(await screen.findByTestId("hub-card-location"));
    const card = await screen.findByTestId("accordion-delivery");
    expect(card).toHaveTextContent(he.market_stands.field_label);
    expect(card).not.toHaveTextContent(he.dashboard.producer.edit_accordion.delivery_none);
  });
});
