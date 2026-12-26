/**
 * MEH-4001 — a business that takes orders on the site leads with «להזמנה».
 *
 * The contact card (and the phone sticky bar while the cart is empty) shows a
 * filled «להזמנה» that scrolls to the «מוצרים» section, with the business's own
 * contact as a round icon beside it: same href, label and tracking as the
 * contact button it replaces. Every other business keeps its contact button.
 * States: takes orders × (0 / 1 / many products), does not take orders,
 * owner preview, no contact detail, website method, hidden bar.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import he from "../messages/he.json";

// The button reads the real he.json copy (approved word for word, Sapir 29/11),
// so a change to the string there turns these tests red.
const ORDER_CTA = he.producer.detail.order_cart.cta;

vi.mock("next-intl", async () => {
  const messages = (await import("../messages/he.json")).default;
  const lookup = (key) => key.split(".").reduce((o, k) => (o == null ? undefined : o[k]), messages);
  return {
    useTranslations: () => (key) => {
      const v = lookup(key);
      return typeof v === "string" ? v : key;
    },
  };
});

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
    expect(screen.getByTestId("site-order-cta")).toHaveTextContent(ORDER_CTA);
    const circle = screen.getByTestId("site-order-contact");
    expect(circle.getAttribute("href")).toMatch(/^https:\/\/wa\.me\/972522518862/);
    expect(circle).toHaveAttribute("aria-label", he.contact_cta.whatsapp);
    expect(screen.queryByTestId("primary-contact-button")).toBeNull();
  });

  it("copy check: the approved string", () => {
    expect(ORDER_CTA).toBe("להזמנה");
  });

  it("the circle carries the method, like the contact button (E2E reads data-method)", () => {
    render(<ContactCard producer={takes(1)} isVacation={false} />);
    expect(screen.getByTestId("site-order-contact")).toHaveAttribute("data-method", "whatsapp");
  });

  it("website method: the circle keeps the referral params and rel=noopener", () => {
    const site = { ...takes(1), phone: null, website: "https://farm.example.com", primary_contact_method: "website" };
    render(<ContactCard producer={site} isVacation={false} />);
    const circle = screen.getByTestId("site-order-contact");
    expect(circle.getAttribute("href")).toContain("utm_source=mehamakor");
    expect(circle).toHaveAttribute("target", "_blank");
    expect(circle).toHaveAttribute("rel", "noopener");
  });

  it("takes orders, no contact detail at all: «להזמנה» alone, no circle", () => {
    const bare = { ...takes(1), phone: null, primary_contact_method: null };
    render(<ContactCard producer={bare} isVacation={false} />);
    expect(screen.getByTestId("site-order-cta")).toHaveTextContent(ORDER_CTA);
    expect(screen.queryByTestId("site-order-contact")).toBeNull();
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
    expect(screen.getByTestId("sticky-site-order-cta")).toHaveTextContent(ORDER_CTA);
    expect(screen.getByTestId("sticky-site-order-contact")).toHaveAttribute("aria-label", he.contact_cta.whatsapp);
    expect(screen.queryByTestId("sticky-primary-cta")).toBeNull();
  });

  it("«להזמנה» in the bar scrolls to «מוצרים»", () => {
    const section = document.createElement("section");
    section.id = "section-products";
    section.scrollIntoView = vi.fn();
    document.body.appendChild(section);
    render(<StickyContactBar producer={takes(2)} isVacation={false} isBarVisible />);
    fireEvent.click(screen.getByTestId("sticky-site-order-cta"));
    expect(section.scrollIntoView).toHaveBeenCalledTimes(1);
    section.remove();
  });

  it("hidden bar: the pair is out of reach (inert shell)", () => {
    render(<StickyContactBar producer={takes(2)} isVacation={false} isBarVisible={false} />);
    expect(screen.getByTestId("sticky-contact-bar")).toHaveAttribute("inert");
  });

  it("owner preview: the bar's circle does not act", () => {
    render(
      <PreviewModeProvider>
        <StickyContactBar producer={takes(1)} isVacation={false} isBarVisible />
      </PreviewModeProvider>,
    );
    const circle = screen.getByTestId("sticky-site-order-contact");
    expect(circle).not.toHaveAttribute("href");
    fireEvent.click(circle);
    expect(tracked).not.toHaveBeenCalled();
  });

  it("takes orders, no contact detail: the bar still shows «להזמנה», as the card does", () => {
    const bare = { ...takes(1), phone: null, primary_contact_method: null };
    render(<StickyContactBar producer={bare} isVacation={false} isBarVisible />);
    expect(screen.getByTestId("sticky-site-order-cta")).toHaveTextContent(ORDER_CTA);
    expect(screen.queryByTestId("sticky-site-order-contact")).toBeNull();
  });

  it("no contact and no site orders: no bar at all (MEH-2836)", () => {
    const bare = { ...base, phone: null, primary_contact_method: null };
    const { container } = render(<StickyContactBar producer={bare} isVacation={false} isBarVisible />);
    expect(container).toBeEmptyDOMElement();
  });

  it("does not take orders: the contact pill as before", () => {
    render(<StickyContactBar producer={{ ...base, products: [product(1)] }} isVacation={false} isBarVisible />);
    expect(screen.getByTestId("sticky-primary-cta")).toBeInTheDocument();
    expect(screen.queryByTestId("sticky-site-order-cta")).toBeNull();
  });
});

describe("vacation with a return date: a working order button is not greyed (MEH-4467)", () => {
  const bar = (producer) => {
    render(<StickyContactBar producer={producer} isVacation isBarVisible />);
    return screen.getByTestId("sticky-contact-bar").style.opacity;
  };

  it("takes orders and has a return date: full strength", () => {
    expect(bar({ ...takes(2), vacation_until: "2099-01-02" })).toBe("1");
  });

  it("takes orders, no return date: dimmed", () => {
    expect(bar(takes(2))).toBe("0.85");
  });
});
