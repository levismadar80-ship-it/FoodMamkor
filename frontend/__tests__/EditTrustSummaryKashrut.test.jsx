import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import EditPage from "@/app/[locale]/producer/dashboard/edit/page";

// MEH-2572: after the certificate lapsed, the closed licence-and-kashrut card
// still summed itself up as «יש תג כשרות», though the badge had left the page.

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: { id: 1, role: "producer" }, loading: false }) }));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/producer/dashboard/edit",
  Link: ({ children }) => <span>{children}</span>,
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => ({ get: () => null }) }));
vi.mock("@/components/ProductsSection", () => ({ default: () => null }));

const COPY = he.dashboard.producer.edit_accordion;
const VERIFIED = {
  id: 1, name: "מאפיית שקד", images: [], categories: [], products: [], city: "חיפה",
  custom_questions: [], phone: "", primary_contact_method: "whatsapp", partner_stores: [], locations: [],
  kashrut_badges: ["rabanut"], kashrut_verified_at: "2025-12-01T10:00:00Z",
};

async function openTrustGroup(profile) {
  api.get.mockImplementation((url) =>
    Promise.resolve({ data: url === "/producers/me" ? profile : [] }));
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <EditPage />
    </NextIntlClientProvider>,
  );
  fireEvent.click(await screen.findByTestId("hub-card-trust"));
  return screen.findByTestId("accordion-trust");
}

beforeEach(() => vi.clearAllMocks());

describe("the licence-and-kashrut card's summary line (MEH-2572)", () => {
  it("lapsed certificate → says it lapsed and claims no badge", async () => {
    const card = await openTrustGroup({ ...VERIFIED, has_current_kashrut: false });
    expect(card).toHaveTextContent(COPY.kashrut_lapsed);
    expect(card).not.toHaveTextContent(COPY.kashrut_has);
  });

  it("current certificate → says there is a badge", async () => {
    const card = await openTrustGroup({ ...VERIFIED, has_current_kashrut: true });
    expect(card).toHaveTextContent(COPY.kashrut_has);
    expect(card).not.toHaveTextContent(COPY.kashrut_lapsed);
  });

  it("never had a certificate → neither", async () => {
    const card = await openTrustGroup({ ...VERIFIED, kashrut_badges: [], kashrut_verified_at: null, has_current_kashrut: false });
    expect(card).toHaveTextContent(COPY.kashrut_none);
    expect(card).not.toHaveTextContent(COPY.kashrut_lapsed);
  });
});
