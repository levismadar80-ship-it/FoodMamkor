import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

/**
 * Stable frame while paging (Sapir 04/12): paging through a business's products
 * must not resize the picture. A list with any photo gives every product the
 * same 4:3 frame, and a paging sheet has one fixed height.
 */

vi.mock("next-intl", () => ({
  useLocale: () => "he",
  useTranslations: (ns) => (key) => (ns ? `${ns}.${key}` : key),
}));
vi.mock("next/image", () => ({
  default: (props) => (
    <img data-testid="sheet-image" src={props.src} alt={props.alt} onError={props.onError} />
  ),
}));
vi.mock("@phosphor-icons/react", async (importOriginal) => {
  const Icon = () => null;
  return { ...(await importOriginal()), ShareNetwork: Icon, Check: Icon, WhatsappLogo: Icon, X: Icon, Phone: Icon, Globe: Icon, EnvelopeSimple: Icon, InstagramLogo: Icon, FacebookLogo: Icon, Receipt: Icon, CalendarCheck: Icon, CaretLeft: Icon, CaretRight: Icon, CaretDown: Icon, Minus: Icon, Plus: Icon, Bell: Icon, BellRinging: Icon, Leaf: Icon, Calendar: Icon, Clock: Icon, Info: Icon, Warning: Icon };
});
vi.mock("@/lib/contact-tracking", () => ({
  pingWhatsAppBeacon: vi.fn(),
  markWhatsAppClickedLocal: vi.fn(),
  trackPrimaryCtaClick: vi.fn(),
}));

import ProductSheet from "@/components/public/ProductSheet";

const producer = { id: 7, name: "קינוחים", phone: "0501234567" };
const PHOTO = "https://res.cloudinary.com/demo/image/upload/v1/cake.jpg";
const withPhoto = { id: 1, name: "עוגת שיש", image_url: PHOTO };
const noPhoto = { id: 2, name: "עוגת קרמבו", image_url: null };

const sheet = (product, extra = {}) => (
  <ProductSheet
    product={product}
    producer={producer}
    index={0}
    total={3}
    onPrev={() => {}}
    onNext={() => {}}
    onClose={() => {}}
    {...extra}
  />
);
// The fixed height, not the `max-h-[85vh]` cap every sheet has.
const FIXED_H = /(^|\s)h-\[85vh\]/;
const frameCls = () => screen.getByTestId("product-sheet-media").className;

describe("ProductSheet — stable frame while paging", () => {
  it("a no-photo product in a list with photos gets the same 4:3 frame as a photo", () => {
    const { rerender } = render(sheet(withPhoto, { listHasPhoto: true }));
    expect(frameCls()).toContain("aspect-[4/3]");
    rerender(sheet(noPhoto, { listHasPhoto: true }));
    expect(frameCls()).toContain("aspect-[4/3]");
    expect(frameCls()).not.toContain("h-28");
    expect(screen.queryByTestId("sheet-image")).toBeNull();
  });

  it("a list with no photo at all has a short bar, and a fixed height lower than the photo one", () => {
    render(sheet(noPhoto, { listHasPhoto: false }));
    expect(frameCls()).toContain("h-[4.25rem]");
    // With no photo anywhere a fixed 85vh was mostly empty space (MEH-4467).
    expect(screen.getByTestId("product-sheet").className).not.toMatch(FIXED_H);
    // …but while paging it is one height, so the arrows stay under the finger.
    expect(screen.getByTestId("product-sheet").className).toContain("h-[min(85vh,30rem)]");
  });

  it("a photo that fails to load keeps the 4:3 frame and shows the initial", () => {
    render(sheet(withPhoto, { listHasPhoto: true }));
    fireEvent.error(screen.getByTestId("sheet-image"));
    expect(screen.queryByTestId("sheet-image")).toBeNull();
    expect(frameCls()).toContain("aspect-[4/3]");
  });

  it("a list with no photo at all draws no grey and no letter", () => {
    render(sheet(noPhoto, { listHasPhoto: false }));
    expect(frameCls()).not.toContain("bg-background");
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("a single product (no paging) keeps the short band even when listHasPhoto", () => {
    render(sheet(noPhoto, { listHasPhoto: true, total: 1 }));
    expect(frameCls()).toContain("h-28");
  });

  it("while paging the sheet has one fixed height, whatever the product", () => {
    const { rerender } = render(sheet(withPhoto, { listHasPhoto: true }));
    expect(screen.getByTestId("product-sheet").className).toMatch(FIXED_H);
    rerender(sheet(noPhoto, { listHasPhoto: true }));
    expect(screen.getByTestId("product-sheet").className).toMatch(FIXED_H);
  });

  it("a single product keeps the content-sized sheet", () => {
    render(sheet(withPhoto, { total: 1 }));
    expect(screen.getByTestId("product-sheet").className).not.toMatch(FIXED_H);
  });
});
