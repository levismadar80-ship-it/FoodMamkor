/**
 * MEH-4001 — a business that takes orders on the site leads with «להזמנה».
 *
 * The contact card (and the phone sticky bar while the cart is empty) shows a
 * filled «להזמנה» that scrolls to the «מוצרים» section, with the business's own
 * contact as a round icon beside it: same href, label and tracking as the
 * contact button it replaces. Every other business keeps its contact button.
 * States: takes orders × (0 / 1 / many products), does not take orders,
 * owner preview.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("next-intl", () => ({
  useTranslations: () => (key) =>
    ({
      "producer.detail.order_cart.cta": "להזמנה",
      "contact_cta.whatsapp": "וואטסאפ",
    })[key] ?? key,
}));

const tracked = vi.fn();
vi.mock("@/lib/contact-tracking", () => ({
  markWhatsAppClickedLocal: vi.fn(),
  pingWhatsAppBeacon: vi.fn(),
  trackContactClick: vi.fn(),
  trackPrimaryCtaClick: (...a) => tracked(...a),
}));

import ContactCard from "@/app/[locale]/producer/[id]/components/ContactCard";
import StickyContactBar from "@/app/[locale]/producer/[id]/components/StickyContactBar";
import { PreviewModeProvider } from "@/lib/preview-mode";

const product = (id) => ({ id, name: `מוצר ${id}` });
const base = {
  id: 7,
  name: "מאפיית הגליל",
  phone: "0522518862",
  primary_contact_method: "whatsapp",
};
const takes = (n) => ({ ...base, takes_site_orders: true, products: Array.from({ length: n }, (_, i) => product(i + 1)) });

beforeEach(() => {
  tracked.mockClear();
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches: false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});

describe("ContactCard — «להזמנה» first (MEH-4001)", () => {
  it.each([1, 5])("takes orders with %i product(s): «להזמנה» + the contact as a circle", (n) => {
    render(<ContactCard producer={takes(n)} isVacation={false} />);
    expect(screen.getByTestId("site-order-cta")).toHaveTextContent("להזמנה");
    const circle = screen.getByTestId("site-order-contact");
    expect(circle.getAttribute("href")).toMatch(/^https:\/\/wa\.me\/972522518862/);
    expect(circle).toHaveAttribute("aria-label", "וואטסאפ");
    expect(screen.queryByTestId("primary-contact-button")).toBeNull();
  });

  it("the circle records the click like the contact button did", () => {
    render(<ContactCard producer={takes(1)} isVacation={false} />);
    fireEvent.click(screen.getByTestId("site-order-contact"));
    expect(tracked).toHaveBeenCalledWith(7, "whatsapp");
  });

  it("«להזמנה» scrolls to the «מוצרים» section", () => {
    const section = document.createElement("section");
    section.id = "section-products";
    section.scrollIntoView = vi.fn();
    document.body.appendChild(section);
    render(<ContactCard producer={takes(2)} isVacation={false} />);
    fireEvent.click(screen.getByTestId("site-order-cta"));
    expect(section.scrollIntoView).toHaveBeenCalledTimes(1);
    section.remove();
  });

  it("takes orders but has no products: nothing to scroll to, the contact button stays", () => {
    render(<ContactCard producer={takes(0)} isVacation={false} />);
    expect(screen.queryByTestId("site-order-cta")).toBeNull();
    expect(screen.getByTestId("primary-contact-button")).toBeInTheDocument();
  });

  it("does not take orders: the contact button as before", () => {
    render(<ContactCard producer={{ ...base, takes_site_orders: false, products: [product(1)] }} isVacation={false} />);
    expect(screen.queryByTestId("site-order-row")).toBeNull();
    expect(screen.getByTestId("primary-contact-button")).toBeInTheDocument();
  });

  it("owner preview: both show, the circle does not act", () => {
    render(
      <PreviewModeProvider>
        <ContactCard producer={takes(1)} isVacation={false} />
      </PreviewModeProvider>,
    );
    expect(screen.getByTestId("site-order-cta")).toBeInTheDocument();
    const circle = screen.getByTestId("site-order-contact");
    expect(circle).not.toHaveAttribute("href");
    expect(circle).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(circle);
    expect(tracked).not.toHaveBeenCalled();
  });
});

describe("StickyContactBar — the same pairing on the phone (MEH-4001)", () => {
  it("takes orders: «להזמנה» + circle, no contact pill", () => {
    render(<StickyContactBar producer={takes(3)} isVacation={false} isBarVisible />);
    expect(screen.getByTestId("sticky-site-order-cta")).toHaveTextContent("להזמנה");
    expect(screen.getByTestId("sticky-site-order-contact")).toHaveAttribute("aria-label", "וואטסאפ");
    expect(screen.queryByTestId("sticky-primary-cta")).toBeNull();
  });

  it("does not take orders: the contact pill as before", () => {
    render(<StickyContactBar producer={{ ...base, products: [product(1)] }} isVacation={false} isBarVisible />);
    expect(screen.getByTestId("sticky-primary-cta")).toBeInTheDocument();
    expect(screen.queryByTestId("sticky-site-order-cta")).toBeNull();
  });
});
