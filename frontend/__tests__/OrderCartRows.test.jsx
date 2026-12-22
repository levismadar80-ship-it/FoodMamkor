import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";

// MEH-3216 stage 5b — «הוספה» on the product rows of a business that takes
// orders, and the order bar. The mocks are ProducerSectionsOrder's.

vi.mock("next-intl", () => ({
  useTranslations: () => (key) => key,
  useFormatter: () => ({ dateTime: () => "" }),
  useLocale: () => "he",
}));

vi.mock("next/image", () => ({ default: (p) => <img alt={p.alt} src={p.src} /> }));
// next/dynamic → the MiniMap marker.
vi.mock("next/dynamic", () => ({ default: () => () => <div data-testid="minimap" /> }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(() => new Promise(() => {})) } }));
// MEH-2659: ProducerActivities (events + group buys) has its own test file.
vi.mock("@/app/[locale]/producer/[id]/components/ProducerActivities", () => ({ default: () => null }));
vi.mock("@/lib/cloudinary", async (importOriginal) => ({
  ...(await importOriginal()), // keep real IMAGE_RATIOS
  optimizeCloudinary: (u) => u,
}));
// MEH-1901: CaretLeft joins the set — the product grid row and signature card
// carry a forward chevron (LEFT in RTL) now that they open the detail sheet.
vi.mock("@phosphor-icons/react", () => ({
  // MEH-3824: offer-switch icons (lib/chip-icons.js)
  Trash: () => null, // MEH-4619: «−» at 1 in OrderStepper
  Basket: () => null,
  CheckCircle: () => null, // MEH-4467: «אישור אוטומטי» mark
  ShoppingBag: () => null, // MEH-4000: site_orders chip icon
  CalendarCheck: () => null, // MEH-4475: open_saturday chip icon
  UsersThree: () => null,
  CalendarBlank: () => null,
  CookingPot: () => null,
  ShareNetwork: () => null, // MEH-3622: ProductSheet's share button
  Check: () => null, // MEH-3622: ProductSheet's share button
  Info: () => <span />, // MEH-2999: fine-print icon
  Leaf: () => <span />,
  // MEH-2654: ProducerSections now loads lib/chip-icons (diet glyphs on rows).
  SealCheck: () => <span />,
  Truck: () => <span />,
  Package: () => <span />,
  Certificate: () => <span />,
  Carrot: () => <span />,
  GrainsSlash: () => <span />,
  Barn: () => <span />,
  Medal: () => <span />,
  HandHeart: () => <span />,
  DropSlash: () => <span />,
  Cube: () => <span />,
  Clock: () => <span />,
  Storefront: () => <span />,
  CaretLeft: () => <span />,
  MapPin: () => <span />,
  WhatsappLogo: () => <span />,
  X: () => <span />,
  // MEH-1916: ProductSheet's per-channel CTA icon set loads through this mock.
  Phone: () => <span />,
  Globe: () => <span />,
  EnvelopeSimple: () => <span />,
  InstagramLogo: () => <span />,
  FacebookLogo: () => <span />,
  Receipt: () => <span />,
  // MEH-2264: OrderWindowScheduleBlock's card icon + disclosure chevron.
  CalendarCheck: () => <span />,
  CaretDown: () => <span />,
  Plus: () => <span />,
  Minus: () => <span />,
}));

vi.mock("@/components/DeliveryBlock", () => ({ default: () => <div data-testid="delivery" /> }));
vi.mock("@/components/ReviewsSection", () => ({ default: () => <div data-testid="reviews" /> }));
vi.mock("@/components/OpeningHours", () => ({ default: () => <div data-testid="hours" /> }));
vi.mock("@/components/DirectoryDisclaimer", () => ({ default: () => <div data-testid="disclaimer" /> }));
vi.mock("@/components/ReportButton", () => ({ default: () => <div data-testid="report" /> }));
// MEH-1306: the owner pencil is self-gating chrome irrelevant to these
// assertions — mock it out so its @/i18n/navigation import never loads.
vi.mock("@/components/OwnerSectionEditLink", () => ({ default: () => null }));
vi.mock("@/components/ProducerCard", () => ({ default: () => null }));
vi.mock("@/components/public/RecipeCard", () => ({ default: () => null }));
vi.mock("@/components/FadeInSection", () => ({
  default: ({ children, ...rest }) => <section {...rest}>{children}</section>,
  REVEAL_PRESET: {},
}));

import ProducerSections from "@/app/[locale]/producer/[id]/components/ProducerSections";
import OrderBar from "@/components/public/OrderBar";
import { setQty } from "@/lib/order-cart";

const A = "0a000000-0000-4000-8000-00000000000a";
const B = "0b000000-0000-4000-8000-00000000000b";
const C = "0c000000-0000-4000-8000-00000000000c";

const producer = {
  id: "7e57a6f0-0000-4000-8000-000000000007",
  name: "מאפייה",
  slug: "bakery",
  products: [
    { id: A, name: "חלה", image_url: null, price_min: 25, price_max: 25 },
    { id: B, name: "עוגה", image_url: null, price_min: 60, price_max: 80 },
    { id: C, name: "יין", image_url: null, price_min: 90, price_max: 90 },
    { id: "d", name: "לא להזמנה", image_url: null, price_min: 10, price_max: 10 },
  ],
};

const menuProduct = (id, name, over = {}) => ({
  id,
  name,
  image_url: null,
  price_min_agorot: 2500,
  price_max_agorot: 2500,
  price_unit: "unit",
  price_is_estimate: false,
  in_stock: true,
  contains_alcohol: false,
  ...over,
});

const MENU_PRODUCTS = [
  menuProduct(A, "חלה"),
  menuProduct(B, "עוגה", { price_min_agorot: 6000, price_is_estimate: true, in_stock: false }),
  menuProduct(C, "יין", { contains_alcohol: true }),
];

const OFFERED_SLOT = { start: "2090-01-06T08:00:00Z", fulfilment: "pickup", alcohol_ok: false };

function Page({ withMenu = true, autoConfirm = false, products = MENU_PRODUCTS, slots = [OFFERED_SLOT], timeMode = "slots", pageProducer = producer, menuProducerId = producer.id }) {
  const [picks, setPicks] = useState({});
  const orderCart = withMenu
    ? {
        menu: { producer_id: menuProducerId, products, slots, time_mode: timeMode, auto_confirm: autoConfirm },
        byId: new Map(MENU_PRODUCTS.map((p) => [p.id, p])),
        picks,
        change: (id, qty) => setPicks((cur) => setQty(cur, { id, qty })),
      }
    : null;
  return (
    <ProducerSections
      producer={pageProducer}
      events={[]}
     
      reviewsContainerRef={{ current: null }}
      reviewsVisible={false}
      orderCart={orderCart}
    />
  );
}

describe("product rows with ordering (MEH-3216 stage 5b)", () => {
  it("a business without ordering shows no «הוספה» and no open line", () => {
    render(<Page withMenu={false} />);
    expect(screen.getAllByTestId("product-row")).toHaveLength(4);
    expect(screen.queryByTestId("order-add")).toBeNull();
    expect(screen.queryByTestId("order-open-line")).toBeNull();
  });

  it("marks «אישור אוטומטי» on the open line only for a business that confirms by itself (MEH-4467)", () => {
    const { unmount } = render(<Page />);
    expect(screen.queryByTestId("order-auto-confirm-mark")).toBeNull();
    unmount();
    render(<Page autoConfirm />);
    expect(within(screen.getByTestId("order-open-line")).getByTestId("order-auto-confirm-mark")).toHaveTextContent("order_sheet.auto_title");
  });

  it.each([
    ["day-only", { timeMode: "day" }],
    ["no slots", { slots: [] }],
    ["only expired slots", { slots: [{ ...OFFERED_SLOT, start: "2000-01-01T08:00:00Z" }] }],
    ["all estimated", { products: [menuProduct(A, "חלה", { price_is_estimate: true })] }],
    ["all sold out", { products: [menuProduct(A, "חלה", { in_stock: false })] }],
    ["no alcohol-eligible slot", { products: [menuProduct(A, "חלה", { contains_alcohol: true })] }],
  ])("never promises automatic confirmation with %s", (_name, extra) => {
    render(<Page autoConfirm {...extra} />);
    expect(screen.getByTestId("order-open-line")).toBeInTheDocument();
    expect(screen.queryByTestId("order-auto-confirm-mark")).not.toBeInTheDocument();
  });

  it("does not show business A's badge on business B while B's menu is loading", () => {
    const nextProducer = { ...producer, id: "7e57a6f0-0000-4000-8000-000000000008" };
    const { rerender } = render(<Page autoConfirm />);
    expect(screen.getByTestId("order-auto-confirm-mark")).toBeInTheDocument();

    rerender(<Page autoConfirm pageProducer={nextProducer} />);
    expect(screen.getByTestId("order-open-line")).toBeInTheDocument();
    expect(screen.queryByTestId("order-auto-confirm-mark")).not.toBeInTheDocument();

    rerender(<Page autoConfirm pageProducer={nextProducer} menuProducerId={nextProducer.id} />);
    expect(screen.getByTestId("order-auto-confirm-mark")).toBeInTheDocument();
  });

  it("offers «הוספה» only on products the menu has, and «אזל כרגע» on a sold-out one", () => {
    render(<Page />);
    expect(screen.getByTestId("order-open-line")).toBeTruthy();
    // חלה and יין are open; עוגה is sold out; the fourth is not on the menu.
    expect(screen.getAllByTestId("order-add")).toHaveLength(2);
    expect(screen.getAllByTestId("order-sold-out")).toHaveLength(1);
    expect(screen.getAllByTestId("order-alcohol")).toHaveLength(1);
    expect(screen.getAllByTestId("order-estimate")).toHaveLength(1);
  });

  // MEH-3974: a range on a unit product is not weighed, so its row says «עד».
  it("an estimate row names weighing only for a weighed product", () => {
    render(<Page />);
    expect(screen.getByTestId("order-estimate").textContent).toBe("producer.detail.order_cart.estimate_range");
  });

  it("the control is a sibling of the row button, never inside it", () => {
    render(<Page />);
    for (const add of screen.getAllByTestId("order-add")) {
      expect(add.closest("[data-testid=product-row]")).toBeNull();
    }
  });

  it("«הוספה» → 1, «+» → 2, «−» twice → back to «הוספה»", () => {
    render(<Page />);
    fireEvent.click(screen.getAllByTestId("order-add")[0]);
    expect(screen.getByTestId("order-qty").textContent).toBe("1");
    fireEvent.click(screen.getByTestId("order-plus"));
    expect(screen.getByTestId("order-qty").textContent).toBe("2");
    fireEvent.click(screen.getByTestId("order-minus"));
    fireEvent.click(screen.getByTestId("order-minus"));
    expect(screen.queryByTestId("order-stepper")).toBeNull();
    expect(screen.getAllByTestId("order-add")).toHaveLength(2);
  });
});

// MEH-3691 (04/12): ProducerDetail hands the business's own account no cart
// (orderCart null) and ownerTakesOrders, so its own page has no «הוספה» and
// says where an order it took by phone is added.
describe("the business's own page (MEH-3691)", () => {
  it("no «הוספה», no open line, a link to add an order in the dashboard", () => {
    render(
      <ProducerSections producer={producer} events={[]} orderCart={null} ownerTakesOrders isOwner />,
    );
    expect(screen.queryByTestId("order-add")).toBeNull();
    expect(screen.queryByTestId("order-open-line")).toBeNull();
    const line = screen.getByTestId("order-owner-line");
    expect(line.textContent).toContain("producer.detail.order_cart.owner_line");
    expect(line.querySelector("a").getAttribute("href")).toContain("/producer/dashboard/orders/new");
  });

  it("a business that takes no orders shows its owner no such line", () => {
    render(<ProducerSections producer={producer} events={[]} orderCart={null} isOwner />);
    expect(screen.queryByTestId("order-owner-line")).toBeNull();
  });
});

describe("OrderBar (MEH-3216 stage 5b)", () => {
  it("renders nothing at zero picks", () => {
    const { container } = render(<OrderBar producer={producer} count={0} totalAgorot={0} onOpen={() => {}} />);
    expect(container.innerHTML).toBe("");
  });

  it("shows the bar key and opens the sheet", () => {
    const onOpen = vi.fn();
    render(<OrderBar producer={producer} count={3} totalAgorot={8600} onOpen={onOpen} />);
    const open = screen.getByTestId("order-bar-open");
    expect(open.textContent).toBe("producer.detail.order_cart.bar");
    fireEvent.click(open);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});

// MEH-3618: the days line on a limited product, on the grid row and on the
// signature card; nothing on a product made every day.
describe("the days line on the business page (MEH-3618)", () => {
  const limited = {
    ...producer,
    top_product_id: A,
    top_product_name: "חלה",
    products: [
      { ...producer.products[0], available_weekdays: 1 << 5 },
      { ...producer.products[1], available_weekdays: 1 << 4 },
      { ...producer.products[2], available_weekdays: null },
    ],
  };
  const renderLimited = () =>
    render(
      <ProducerSections
        producer={limited}
        events={[]}
       
        reviewsContainerRef={{ current: null }}
        reviewsVisible={false}
        orderCart={null}
      />,
    );

  it("the signature card carries its product's line", () => {
    renderLimited();
    const card = screen.getByTestId("signature-product-trigger");
    expect(card.querySelectorAll('[data-testid="product-weekdays-line"]')).toHaveLength(1);
  });

  it("a limited grid row carries the line, an every-day row does not", () => {
    renderLimited();
    const rows = screen.getAllByTestId("product-row");
    const lines = rows.map((r) => r.querySelectorAll('[data-testid="product-weekdays-line"]').length);
    expect(lines).toEqual([1, 0]); // עוגה (Thursday), יין (every day)
  });
});
