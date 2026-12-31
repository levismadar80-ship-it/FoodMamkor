// MEH-3691 (04/12): on the business's OWN page ProducerDetail hands no cart to
// the product rows and shows no order bar, even with picks saved from before
// (the order route answers 403 to the owner). Another visitor keeps both.
// Shown red (PR body): isOwner forced false in ProducerDetail.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

const state = { user: null };
const sectionProps = [];

vi.mock("next/navigation", () => ({ useParams: () => ({ id: "p1" }) }));
vi.mock("next-intl", () => ({ useLocale: () => "he", useTranslations: () => (key) => key }));
vi.mock("next/dynamic", () => ({ default: () => () => <div data-testid="order-sheet" /> }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: state.user }) }));
vi.mock("@/components/ImageGallery", () => ({ default: () => null }));
vi.mock("@/components/OwnerSectionEditLink", () => ({ default: () => null }));
vi.mock("@/components/SectionAnchorNav", () => ({ default: () => null }));
vi.mock("@/components/ProducerUpdatesButton", () => ({ default: () => null }));
vi.mock("@/app/[locale]/producer/[id]/components/ContactCard", () => ({ default: () => null }));
vi.mock("@/app/[locale]/producer/[id]/components/AssistantSidebar", () => ({ default: () => null }));
vi.mock("@/app/[locale]/producer/[id]/components/OtherBusinesses", () => ({ default: () => null }));
vi.mock("@/app/[locale]/producer/[id]/components/OwnerEditBar", () => ({ default: () => null }));
vi.mock("@/app/[locale]/producer/[id]/components/ProducerHeader", () => ({ default: () => null }));
vi.mock("@/app/[locale]/producer/[id]/components/ProducerSections", () => ({
  default: (props) => {
    sectionProps.push(props);
    return null;
  },
}));
vi.mock("@/app/[locale]/producer/[id]/lib/section-nav", () => ({ getSectionNavItems: () => [] }));
vi.mock("@/app/[locale]/producer/[id]/components/StickyContactBar", () => ({
  default: () => <div data-testid="sticky-contact" />,
}));
vi.mock("@/components/public/OrderBar", () => ({ takesSiteOrdersFirst: () => false, default: ({ minimumAgorot, onOpen }) => <button type="button" data-testid="order-bar" aria-label="order-bar" data-minimum={minimumAgorot} onClick={onOpen} /> }));
vi.mock("@/lib/use-order-cart", () => ({
  useOrderCart: () => ({ menu: { products: [], min_order_agorot: 10000 }, byId: new Map(), picks: { a: 2 }, count: 2, totalAgorot: 5000 }),
}));
vi.mock("@/app/[locale]/producer/[id]/hooks/useProducerData", () => ({
  useProducerData: () => ({
    producer: { id: "p1", name: "מאפיית הגבעה", images: [], categories: [] },
    loading: false,
    similarProducers: [],
    nearbyProducers: [],
  }),
}));
vi.mock("@/app/[locale]/producer/[id]/hooks/useProducerActivities", () => ({
  useProducerActivities: () => ({ events: [], experiences: [], groupBuys: [], ready: true }),
}));
vi.mock("@/app/[locale]/producer/[id]/hooks/useStickyBar", () => ({
  useStickyBar: () => ({ inlineCTARef: { current: null }, isBarVisible: false }),
}));

vi.mock("@/lib/analytics", async (importOriginal) => ({ ...(await importOriginal()), trackEvent: vi.fn() }));

import { trackEvent } from "@/lib/analytics";
import ProducerDetail from "@/app/[locale]/producer/[id]/ProducerDetail";
import { PreviewModeProvider } from "@/lib/preview-mode";

afterEach(() => {
  cleanup();
  sectionProps.length = 0;
});

describe("ProducerDetail — the owner's own page", () => {
  it("the owner: no cart for the rows, no order bar, the dashboard line on", () => {
    state.user = { id: "u1", producer_id: "p1" };
    render(<ProducerDetail />);
    const props = sectionProps.at(-1);
    expect(props.orderCart).toBeNull();
    expect(props.ownerTakesOrders).toBe(true);
    expect(props.isOwner).toBe(true);
    expect(screen.queryByTestId("order-bar")).toBeNull();
    expect(screen.getByTestId("sticky-contact")).toBeTruthy();
  });

  it("another business's owner: the cart and the order bar as for any buyer", () => {
    state.user = { id: "u2", producer_id: "p2" };
    render(<ProducerDetail />);
    const props = sectionProps.at(-1);
    expect(props.orderCart?.count).toBe(2);
    expect(props.ownerTakesOrders).toBe(false);
    expect(screen.getByTestId("order-bar")).toBeTruthy();
  });

  it("a guest: the cart and the order bar", () => {
    state.user = null;
    render(<ProducerDetail />);
    expect(sectionProps.at(-1).orderCart?.count).toBe(2);
    // The bar gets the business's minimum order (components/public/MinOrderProgress.jsx).
    expect(screen.getByTestId("order-bar").dataset.minimum).toBe("10000");
  });

  // MEH-4467: how many buyers open the order form; the owner's own does not count.
  it.each([
    ["a guest", (page) => page, 1],
    ["the owner's order page", (page) => <PreviewModeProvider ownerOrderMenu manualOrder>{page}</PreviewModeProvider>, 0],
  ])("opening the order form is counted: %s", (_who, wrap, times) => {
    vi.mocked(trackEvent).mockClear();
    state.user = null;
    render(wrap(<ProducerDetail />));
    fireEvent.click(screen.getByTestId("order-bar"));
    expect(vi.mocked(trackEvent).mock.calls.filter(([name]) => name === "order_form_opened")).toHaveLength(times);
  });

  // Train 3 (04/12): «הוספת הזמנה» renders this page for the owner inside
  // PreviewModeProvider manualOrder; hiding the cart there left no «הוספה» at
  // all (flows/61 red). Shown red: noCart without the ownerOrderMenu term.
  it("the owner's own «הוספת הזמנה» page: the cart and the order bar stay", () => {
    state.user = { id: "u1", producer_id: "p1" };
    render(
      <PreviewModeProvider ownerOrderMenu manualOrder>
        <ProducerDetail />
      </PreviewModeProvider>,
    );
    const props = sectionProps.at(-1);
    expect(props.orderCart?.count).toBe(2);
    expect(props.ownerTakesOrders).toBe(false);
    expect(screen.getByTestId("order-bar")).toBeTruthy();
  });
});
