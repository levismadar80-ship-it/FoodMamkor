import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";

/**
 * MEH-4692. The product sheet on a business that takes orders on the site leads with
 * the order control, not with the contact button. Before the fix a plain
 * product (no sizes, no add-ons) opened a sheet whose only action was «שאלו
 * על המוצר בוואטסאפ», while its own row had «הוספה» (Sapir 16/12, staging).
 */

vi.mock("next-intl", () => ({
  useLocale: () => "he",
  useTranslations: () => (key) => key,
  useFormatter: () => ({ dateTime: () => "" }),
}));
vi.mock("next/image", () => ({ default: (props) => <span role="img" aria-label={props.alt} /> }));
vi.mock("@phosphor-icons/react", async (importOriginal) => {
  const Icon = () => null;
  return { ...(await importOriginal()), ...Object.fromEntries(
    ["WhatsappLogo", "X", "CaretLeft", "CaretRight", "CaretDown", "Phone", "Globe", "EnvelopeSimple",
      "InstagramLogo", "FacebookLogo", "Receipt", "CalendarCheck", "ShareNetwork", "Check", "Plus", "Minus", "Trash",
      "Bell", "BellRinging", "Info"].map((n) => [n, Icon]),
  ) };
});
vi.mock("@/lib/contact-tracking", () => ({
  pingWhatsAppBeacon: () => {},
  markWhatsAppClickedLocal: () => {},
  trackPrimaryCtaClick: () => {},
}));

import ProductSheet from "@/components/public/ProductSheet";
import RowOrderControl from "@/components/public/RowOrderControl";

const producer = { id: 7, name: "מאפיית בדיקה", phone: "0501234567", primary_contact_method: "whatsapp" };
const product = { id: 11, name: "חלה", price_min: 28 };
const orderable = { id: "11", name: "חלה", in_stock: true, price_agorot: 2800 };

function renderSheet(order) {
  return render(<ProductSheet product={product} producer={producer} onClose={() => {}} order={order} />);
}

describe("ProductSheet — what the footer offers", () => {
  it("orderable plain product: the add control leads, WhatsApp is the quiet link", () => {
    const onChange = vi.fn();
    renderSheet({ orderable, picks: {}, onChange });
    const order = screen.getByTestId("product-sheet-order");
    fireEvent.click(within(order).getByTestId("order-add"));
    expect(onChange).toHaveBeenCalledWith("11", 1);
    // The loud WhatsApp button is gone; the contact stays as a text link.
    expect(screen.queryByTestId("product-sheet-wa-cta")).toBeNull();
    expect(screen.getByTestId("product-sheet-contact-secondary").getAttribute("href")).toMatch(/^https:\/\/wa\.me\//);
  });

  it("orderable plain product already in the cart: the sheet shows the same count as the row", () => {
    renderSheet({ orderable, picks: { "11": 2 }, onChange: () => {} });
    expect(within(screen.getByTestId("product-sheet-order")).getByTestId("order-qty").textContent).toBe("2");
  });

  it("marked out with none in the cart: «לעדכן אותי» once, in the body, no add control", () => {
    renderSheet({ orderable: { ...orderable, in_stock: false }, picks: {}, onChange: () => {} });
    expect(screen.queryByTestId("product-sheet-order")).toBeNull();
    expect(screen.queryByTestId("product-sheet-wa-cta")).toBeNull();
  });

  it("marked out but already in the cart: the footer shows what the row shows", () => {
    const picks = { "11": 1 };
    const sheetOrder = { orderable: { ...orderable, in_stock: false }, picks, onChange: () => {} };
    const { unmount } = render(
      <RowOrderControl orderable={sheetOrder.orderable} picks={picks} onChange={() => {}} onChoose={() => {}} />,
    );
    const rowHtml = document.body.innerHTML;
    unmount();
    renderSheet(sheetOrder);
    expect(screen.getByTestId("product-sheet-order").innerHTML).toBe(rowHtml.replace(/^<div>|<\/div>$/g, ""));
  });

  it("product with sizes: «הוספה» stays per size in the body, the footer adds none", () => {
    const withSizes = {
      ...orderable,
      variants: [
        { id: "a", name: "קטנה", price_agorot: 2000, in_stock: true },
        { id: "b", name: "גדולה", price_agorot: 3000, in_stock: true },
      ],
    };
    render(
      <ProductSheet
        product={{ ...product, variants: withSizes.variants }}
        producer={producer}
        onClose={() => {}}
        order={{ orderable: withSizes, picks: {}, onChange: () => {} }}
      />,
    );
    expect(screen.queryByTestId("product-sheet-order")).toBeNull();
    expect(screen.getAllByTestId("order-add")).toHaveLength(2);
    expect(screen.queryByTestId("product-sheet-wa-cta")).toBeNull();
    // No add control in the footer, so the link does not open with «או».
    expect(screen.getByTestId("product-sheet-contact-secondary").textContent).toBe(
      "producer.detail.sections.products.sheet_cta",
    );
  });

  it("shared link opened before the order menu arrives: no loud WhatsApp button flashes first", () => {
    render(
      <ProductSheet
        product={product}
        producer={{ ...producer, takes_site_orders: true, products: [product] }}
        onClose={() => {}}
        order={null}
        menuPending
      />,
    );
    expect(screen.queryByTestId("product-sheet-wa-cta")).toBeNull();
    expect(screen.getByTestId("product-sheet-contact-secondary")).toBeTruthy();
  });

  it("menu read ended with no menu (failed, paused, nothing orderable): the WhatsApp button comes back", () => {
    render(
      <ProductSheet
        product={product}
        producer={{ ...producer, takes_site_orders: true, products: [product] }}
        onClose={() => {}}
        order={null}
      />,
    );
    expect(screen.getByTestId("product-sheet-wa-cta")).toBeTruthy();
  });

  it("business that takes no site orders: the WhatsApp button stays the main action", () => {
    renderSheet(null);
    expect(screen.queryByTestId("product-sheet-order")).toBeNull();
    expect(screen.getByTestId("product-sheet-wa-cta")).toBeTruthy();
  });

  // MEH-4821: the order bar of the page is behind the sheet, so once this
  // product is in the cart the sheet carries the same «להזמנה · N · ₪».
  describe("the way on to the order", () => {
    const cart = { count: 3, totalAgorot: 8400 };

    it("not in the cart yet: no order button, even with other products in the cart", () => {
      renderSheet({ orderable, picks: { other: 3 }, onChange: () => {}, ...cart, onOpenOrder: () => {} });
      expect(screen.queryByTestId("product-sheet-open-order")).toBeNull();
      // MEH-4821: a question about the product stands by its price, not under «הוספה».
      const ask = screen.getByTestId("product-sheet-contact-secondary");
      expect(ask.textContent).toBe("producer.detail.sections.products.sheet_ask_wa");
      expect(ask.compareDocumentPosition(screen.getByTestId("product-sheet-order")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("in the cart: the button opens the order, the stepper stays, the contact is a circle about this product", () => {
      const onOpenOrder = vi.fn();
      renderSheet({ orderable, picks: { "11": 1 }, onChange: () => {}, ...cart, onOpenOrder });
      expect(within(screen.getByTestId("product-sheet-order")).getByTestId("order-qty").textContent).toBe("1");
      const button = screen.getByTestId("product-sheet-open-order");
      // Above the stepper, so a second tap on «+» does not land on this button.
      expect(button.compareDocumentPosition(screen.getByTestId("product-sheet-order")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(button.textContent).toContain("producer.detail.order_cart.bar");
      fireEvent.click(button);
      expect(onOpenOrder).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId("product-sheet-contact-secondary")).toBeNull();
      const contact = screen.getByTestId("product-sheet-contact-circle");
      expect(contact.getAttribute("aria-label")).toBe("producer.detail.sections.products.sheet_cta");
      expect(decodeURIComponent(contact.getAttribute("href") ?? "")).toContain("sheet_wa_prefill");
    });

    it("a product with sizes, one of them in the cart: the button is there too", () => {
      const variants = [
        { id: "a", name: "קטנה", price_agorot: 2000, in_stock: true },
        { id: "b", name: "גדולה", price_agorot: 3000, in_stock: true },
      ];
      render(
        <ProductSheet
          product={{ ...product, variants }}
          producer={producer}
          onClose={() => {}}
          order={{ orderable: { ...orderable, variants }, picks: { "11~a": 1 }, onChange: () => {}, ...cart, onOpenOrder: () => {} }}
        />,
      );
      expect(screen.getByTestId("product-sheet-open-order")).toBeTruthy();
      expect(screen.getByTestId("order-add")).toBeTruthy(); // the other size can still be added
    });

    it("no phone, no other channel: the order button stands alone", () => {
      render(
        <ProductSheet
          product={product}
          producer={{ ...producer, phone: null }}
          onClose={() => {}}
          order={{ orderable, picks: { "11": 1 }, onChange: () => {}, ...cart, onOpenOrder: () => {} }}
        />,
      );
      expect(screen.getByTestId("product-sheet-open-order")).toBeTruthy();
      expect(screen.queryByTestId("product-sheet-contact-circle")).toBeNull();
      // The footer grows upwards here, so the button goes above the stepper: a
      // second quick tap on «הוספה» must not land on it.
      const open = screen.getByTestId("product-sheet-open-order");
      const stepper = screen.getByTestId("product-sheet-order");
      expect(open.compareDocumentPosition(stepper) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  });
});
