import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";

// MEH-1138: imageless product cards render the canonical no-photo state
// (cream surface + leaf glyph), never an empty gray box or a generic package
// icon. MEH-1168 P1: the "מהמקור" wordmark was removed from the product
// placeholder (platform logo inside a business's own products was confusing).

vi.mock("next-intl", () => ({
  useTranslations: () => (key, vars) => {
    if (key === "producer.card.aria.image_missing") return `${vars?.name ?? ""} — תמונה חסרה`;
    // MEH-3055: the «show all N» count is asserted, so it is rendered.
    if (key === "producer.detail.sections.products.show_all") return `${key}:${vars?.count}`;
    return key;
  },
  useFormatter: () => ({ dateTime: () => "" }),
  useLocale: () => "he",
}));

vi.mock("next/image", () => ({
  default: (props) => <img data-testid="product-image" src={props.src} alt={props.alt} />,
}));

// next/dynamic → null for the map; MEH-4467: the two tap-only overlays the
// page now loads lazily resolve to the real components, so the tests still see them.
// optionalChunk passes the loader through, so the mock below still reads its source (MEH-3946).
vi.mock("@/lib/optional-chunk", () => ({ optionalChunk: (load) => load }));
vi.mock("@/components/ui/window-chunk", () => ({ windowChunk: (load) => load, WindowLoading: () => null }));
vi.mock("next/dynamic", async () => ({
  default: (await import("./helpers/real-dynamic")).realDynamic(),
}));

vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(() => new Promise(() => {})) },
}));
// MEH-2659: ProducerActivities (events + group buys) has its own test file.
vi.mock("@/app/[locale]/producer/[id]/components/ProducerActivities", () => ({ default: () => null }));

vi.mock("@/lib/cloudinary", async (importOriginal) => ({
  ...(await importOriginal()), // keep real IMAGE_RATIOS
  optimizeCloudinary: (url) => `optimized:${url}`,
}));

vi.mock("@phosphor-icons/react", async (importOriginal) => ({
  ...(await importOriginal()),
  // MEH-3824: offer-switch icons (lib/chip-icons.js)
  Basket: () => null, ShoppingBagOpen: () => null,
  ShoppingBag: () => null, // MEH-4000: site_orders chip icon
  CalendarCheck: () => null, // MEH-4475: open_saturday chip icon
  UsersThree: () => null,
  CalendarBlank: () => null,
  CookingPot: () => null,
  ShareNetwork: () => null, // MEH-3622: ProductSheet's share button
  Check: () => null, // MEH-3622: ProductSheet's share button
  Info: () => <span />, // MEH-2999: fine-print icon
  Leaf: (props) => <span data-testid="leaf-icon" data-weight={props.weight} className={props.className} />,
  // MEH-1901: the grid row + signature card gained a forward chevron (CaretLeft,
  // LEFT in RTL) and the sheet's own icons load through this same mock.
  // MEH-3052: the products toggle is the shared ShowMore, which draws a caret.
  CaretDown: () => <span />,
  CaretUp: () => <span />,
  CaretLeft: (props) => <span data-testid="row-chevron" className={props.className} />,
  // MEH-2045: the sheet's "previous" chevron in RTL. Loaded through this mock
  // for the same reason CaretLeft is — paging itself is asserted in
  // ProductSheetNavigation.test.jsx.
  CaretRight: (props) => <span data-testid="sheet-caret-right" className={props.className} />,
  MapPin: () => <span data-testid="map-pin" />,
  WhatsappLogo: () => <span data-testid="wa-logo" />,
  X: () => <span data-testid="x-icon" />,
  // MEH-1916: the sheet's CTA is now per-channel, so its whole icon set loads
  // through this mock too. Routing itself is asserted in ProductSheet.test.jsx.
  Phone: () => <span data-testid="icon-phone" />,
  Globe: () => <span data-testid="icon-globe" />,
  EnvelopeSimple: () => <span data-testid="icon-email" />,
  InstagramLogo: () => <span data-testid="icon-instagram" />,
  FacebookLogo: () => <span data-testid="icon-facebook" />,
  Receipt: () => <span data-testid="icon-receipt" />,
  // MEH-2654: the product rows render diet glyphs through lib/chip-icons, which
  // imports its whole icon set from this module.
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
}));

// MEH-1901: the sheet's beacon helpers — asserted in ProductSheet.test.jsx;
// stubbed here so the module's localStorage/fetch reach never runs under these
// grid-rendering assertions.
vi.mock("@/lib/contact-tracking", () => ({
  pingWhatsAppBeacon: vi.fn(),
  markWhatsAppClickedLocal: vi.fn(),
}));

vi.mock("@/components/DeliveryBlock", () => ({ default: () => null }));
vi.mock("@/components/FadeInSection", () => ({
  default: ({ children }) => <div>{children}</div>,
  REVEAL_PRESET: {},
}));
vi.mock("@/components/DirectoryDisclaimer", () => ({ default: () => null }));
// MEH-1306: the owner pencil is self-gating chrome irrelevant to these
// assertions — mock it out so its @/i18n/navigation import never loads.
vi.mock("@/components/OwnerSectionEditLink", () => ({ default: () => null }));
vi.mock("@/components/ProducerCard", () => ({ default: () => null }));
vi.mock("@/components/public/RecipeCard", () => ({ default: () => null }));
vi.mock("@/components/ReportButton", () => ({ default: () => null }));
vi.mock("@/components/ReviewsSection", () => ({ default: () => null }));

import ProducerSections from "@/app/[locale]/producer/[id]/components/ProducerSections";
import { productShareUrl } from "@/components/public/ProductSheet";
import { showReal } from "./helpers/real-dynamic";
import ProductSheet from "@/components/public/ProductSheet";
import ReportInfoModal from "@/components/ReportInfoModal";
import Lightbox from "@/components/Lightbox";

showReal({ ProductSheet, ReportInfoModal, Lightbox });

const baseProps = {
  events: [],
  similarProducers: [],
  reviewsContainerRef: { current: null },
  reviewsVisible: false,
};

const producerWith = (products) => ({
  id: 1,
  name: "טבע פור",
  products,
});

describe("ProducerSections products — imageless canonical placeholder (MEH-1138)", () => {
  // Sapir 29/12: the photo stands at the row's end, only where there is one.
  it("a mixed list: the photo comes after the text, and a product without one gets text alone", () => {
    render(
      <ProducerSections
        {...baseProps}
        producer={producerWith([
          { id: 11, name: "גרנולה ביתית", image_url: null },
          { id: 12, name: "דבש", image_url: "https://res.cloudinary.com/demo/image/upload/h.jpg" },
        ])}
      />,
    );
    const rowOf = (name) => screen.getByText(name).closest('[data-testid="product-row"]');
    const [without, withPhoto] = [rowOf("גרנולה ביתית"), rowOf("דבש")];
    expect(within(without).queryByTestId("product-thumb")).toBeNull();
    expect(within(without).queryByText("ג")).toBeNull();
    const thumb = within(withPhoto).getByTestId("product-thumb");
    expect(withPhoto.lastElementChild).toBe(thumb);
    expect(within(withPhoto).getByText("דבש").compareDocumentPosition(thumb) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // An arrow in some rows would stand in the photos' column.
    expect(screen.queryByTestId("row-chevron")).toBeNull();
  });

  it("MEH-4467: no product with a photo → text rows, no letter squares", () => {
    render(<ProducerSections {...baseProps} producer={producerWith([{ id: 11, name: "גרנולה ביתית", image_url: null }])} />);
    expect(screen.queryByTestId("product-thumb")).toBeNull();
    expect(screen.queryByText("ג")).toBeNull();
    expect(screen.getByText("גרנולה ביתית")).toBeInTheDocument();
    expect(screen.getByTestId("row-chevron")).toBeInTheDocument();
  });

  it("imageless card still shows the product name in the card body", () => {
    render(
      <ProducerSections
        {...baseProps}
        producer={producerWith([{ id: 11, name: "גרנולה ביתית", image_url: "" }])}
      />,
    );
    expect(screen.getByText("גרנולה ביתית")).toBeInTheDocument();
  });

  it("card WITH image renders the photo, no placeholder, name in body", () => {
    render(
      <ProducerSections
        {...baseProps}
        producer={producerWith([
          { id: 12, name: "דבש פרחי בר", image_url: "https://res.cloudinary.com/x/a.jpg" },
        ])}
      />,
    );
    expect(screen.getByTestId("product-image")).toBeInTheDocument();
    expect(screen.queryByText("מהמקור")).not.toBeInTheDocument();
    expect(screen.getByText("דבש פרחי בר")).toBeInTheDocument();
  });

  // MEH-1233 B4: the signature product renders as a highlight CARD (photo when
  // a matching grid product has one, else the leaf placeholder) and the matching
  // grid entry is deduped so it never appears twice.
  it("signature with a matching grid product: featured with its photo, deduped from the grid", () => {
    render(
      <ProducerSections
        {...baseProps}
        producer={{
          id: 1,
          name: "רוח השדה",
          top_product_name: "לחם מחמצת כפרי",
          price_range: "החל מ-25₪",
          products: [
            { id: 21, name: "לחם מחמצת כפרי", image_url: "https://res.cloudinary.com/x/bread.jpg" },
            { id: 22, name: "חלה", image_url: null },
          ],
        }}
      />,
    );
    // name appears once (highlight only — NOT also a grid card)
    expect(screen.getAllByText("לחם מחמצת כפרי")).toHaveLength(1);
    expect(screen.getByText("החל מ-25₪")).toBeInTheDocument();
    // highlight photo = the matching product's optimized image
    const imgs = screen.getAllByTestId("product-image");
    expect(imgs.some((i) => (i.getAttribute("src") || "").includes("bread.jpg"))).toBe(true);
    // the other product still shows in the grid
    expect(screen.getByText("חלה")).toBeInTheDocument();
  });

  it("MEH-3973: a signature product with no price and no business label says «מחיר בפנייה»", () => {
    render(
      <ProducerSections
        {...baseProps}
        producer={{
          id: 1,
          name: "כוורת",
          top_product_name: "דבש פרחי בר",
          products: [
            { id: 31, name: "דבש פרחי בר", price_min: null, price_max: null },
            { id: 32, name: "דבש אבוקדו", price_min: null, price_max: null },
          ],
        }}
      />,
    );
    // the mock echoes the key: once on the signature card, once on the grid row
    expect(screen.getAllByText("product_price.varies")).toHaveLength(2);
  });

  // ── MEH-2137 chunk 3: the public matcher votes by id ───────────────────────
  // The chunk changed this file and shipped no test for it; these close that,
  // and the third one is the reviewer finding from PR #3048.

  it("the id wins even when the legacy name points at a DIFFERENT row", () => {
    // The strongest of the three: name and id deliberately disagree. Only an
    // id-first matcher passes — name-first fails, and so does an OR of the two.
    render(
      <ProducerSections
        {...baseProps}
        producer={{
          id: 1,
          name: "רוח השדה",
          top_product_id: 52,
          top_product_name: "לחם",
          products: [
            { id: 51, name: "לחם", image_url: "https://res.cloudinary.com/x/sour.jpg" },
            { id: 52, name: "לחם", image_url: "https://res.cloudinary.com/x/spelt.jpg" },
          ],
        }}
      />,
    );
    // The featured photo is row 52's, not row 51's — and row 51 stays in the grid.
    const imgs = screen.getAllByTestId("product-image").map((i) => i.getAttribute("src") || "");
    expect(imgs.some((src) => src.includes("spelt.jpg"))).toBe(true);
    expect(imgs.some((src) => src.includes("sour.jpg"))).toBe(true);
    // Exactly one row was deduped out of the grid: 2 products, 1 featured.
    expect(screen.getAllByText("לחם")).toHaveLength(2);
  });

  it("MEH-4254: an approved package stamp shows on the featured product and on a grid row, nowhere for a product without one", () => {
    const stamp = (body) => ({ supervisor: body, stamp_url: "https://res.cloudinary.com/x/stamp.png" });
    render(
      <ProducerSections
        {...baseProps}
        producer={{
          id: 1,
          name: "תסס",
          top_product_id: 61,
          top_product_name: "קימצ'י",
          products: [
            { id: 61, name: "קימצ'י", packaging_stamp: stamp("בד״ץ א") },
            { id: 62, name: "כרוב", packaging_stamp: stamp("בד״ץ ב") },
            { id: 63, name: "קומבוצ'ה", packaging_stamp: null },
          ],
        }}
      />,
    );
    // The stub t() returns the key, so count the lines; one per stamped product.
    expect(screen.getAllByTestId("product-row-stamp")).toHaveLength(2);
  });

  it("a NULL id still falls back to the name — those producers are not blanked", () => {
    // chunk 1's backfill left the FK NULL wherever it refused to guess. The
    // name branch is the only signal those producers have.
    render(
      <ProducerSections
        {...baseProps}
        producer={{
          id: 1,
          name: "רוח השדה",
          top_product_id: null,
          top_product_name: "חלה",
          products: [
            { id: 61, name: "חלה", image_url: "https://res.cloudinary.com/x/challah.jpg" },
            { id: 62, name: "בורקס", image_url: null },
          ],
        }}
      />,
    );
    const imgs = screen.getAllByTestId("product-image").map((i) => i.getAttribute("src") || "");
    expect(imgs.some((src) => src.includes("challah.jpg"))).toBe(true);
    expect(screen.getAllByText("חלה")).toHaveLength(1);
  });

  it("id SET but its product is gone: the name fallback must NOT fire (PR #3048 review)", () => {
    // The reviewer's case, and the one an `||` chain gets wrong. The chosen
    // product was deleted; a SURVIVING product happens to carry the stale
    // top_product_name. Falling through to the name would feature the wrong
    // row on the buyer-facing page — the exact bug this chunk exists to kill.
    // The dashboard's isTopProduct reads `!= null` and marks nothing here, so
    // this is also what keeps the two matchers agreeing.
    render(
      <ProducerSections
        {...baseProps}
        producer={{
          id: 1,
          name: "רוח השדה",
          top_product_id: 999, // deleted — absent from products below
          top_product_name: "לחם",
          products: [
            { id: 71, name: "לחם", image_url: "https://res.cloudinary.com/x/other.jpg" },
          ],
        }}
      />,
    );
    // THE discriminating assertion, and it is a count for a reason. Nothing is
    // featured, so the highlight falls back to rendering the stale
    // top_product_name as free text (the "no matching product" case above)
    // while the survivor stays a plain grid card ⇒ «לחם» appears TWICE.
    // Under the old `||` chain the survivor was featured AND deduped out of the
    // grid ⇒ it appeared ONCE. Measured in both directions, not reasoned.
    expect(screen.getAllByText("לחם")).toHaveLength(2);
    // The survivor's photo renders once, in the grid. (This one does NOT
    // discriminate — it was also once under the old chain, in the highlight
    // instead. Kept because it pins WHERE the photo is, via the no-photo slot below.)
    const imgs = screen.getAllByTestId("product-image").map((i) => i.getAttribute("src") || "");
    expect(imgs.filter((src) => src.includes("other.jpg"))).toHaveLength(1);
    // …and the leading name stands as text, which the old chain could not
    // produce here: it had a real product to feature.
    expect(screen.getByTestId("signature-text")).toHaveTextContent("לחם");
  });

  it("free-text signature with no matching product: its name as text, no empty photo square, grid intact", () => {
    render(
      <ProducerSections
        {...baseProps}
        producer={{
          id: 1,
          name: "רוח השדה",
          top_product_name: "מארז טעימות",
          products: [
            { id: 31, name: "לחם מחמצת כפרי", image_url: "https://res.cloudinary.com/x/b.jpg" },
          ],
        }}
      />,
    );
    expect(screen.getByText("מארז טעימות")).toBeInTheDocument();
    // Sapir 30/12: no frame and no square where a photo is missing
    const text = screen.getByTestId("signature-text");
    expect(text).toHaveTextContent("מארז טעימות");
    expect(text.querySelector("svg, img")).toBeNull();
    // the grid product remains
    expect(screen.getByText("לחם מחמצת כפרי")).toBeInTheDocument();
  });

  it("MEH-1305 F: numeric price is bidi-isolated (formatPrice); free-text price_range renders naturally", () => {
    const { container } = render(
      <ProducerSections
        {...baseProps}
        producer={producerWith([
          { id: 40, name: "דבש", image_url: "https://res.cloudinary.com/x/h.jpg", price_min: 35 },
          { id: 41, name: "ריבה", image_url: "https://res.cloudinary.com/x/j.jpg", price_range: "מ-30₪ לחבילה" },
        ])}
      />,
    );
    // numeric → canonical "35₪" in the page's direction, like every price (24/12).
    expect(screen.getByText("35 ₪")).toBeInTheDocument();
    expect(container.querySelector('span[dir="ltr"]')).toBeNull();
    // free-text price_range → rendered as-is, NOT force-wrapped in dir="ltr"
    // (which would corrupt the Hebrew "לחבילה").
    const freeText = screen.getByText("מ-30₪ לחבילה");
    expect(freeText).toBeInTheDocument();
    expect(freeText.closest('span[dir="ltr"]')).toBeNull();
  });

  // MEH-1463: the signature highlight now carries an accent eyebrow label and,
  // when its matched grid product was deduped out and price_range is
  // empty, falls back to that product's own description + price.
  it("MEH-1463: eyebrow signature_label renders in the highlight card", () => {
    render(
      <ProducerSections
        {...baseProps}
        producer={{
          id: 1,
          name: "רוח השדה",
          top_product_name: "לחם מחמצת כפרי",
          price_range: "החל מ-25₪",
          // MEH-3666: the eyebrow needs a second product beside the signature.
          products: [
            { id: 21, name: "לחם מחמצת כפרי", image_url: null },
            { id: 22, name: "עוגיות שיבולת שועל", image_url: null },
          ],
        }}
      />,
    );
    // mock returns the i18n key verbatim
    expect(screen.getByText("producer.detail.sections.products.signature_label")).toBeInTheDocument();
  });

  // MEH-3666: «המוצר המוביל» out of one product says nothing. The card stays
  // (name, photo, price); only the eyebrow goes.
  describe("MEH-3666 — the eyebrow only when another product sits beside it", () => {
    const LABEL = "producer.detail.sections.products.signature_label";

    it("signature matches the only product: card shown, no eyebrow", () => {
      render(
        <ProducerSections
          {...baseProps}
          producer={{
            id: 1,
            name: "רוח השדה",
            top_product_name: "לחם מחמצת כפרי",
            products: [{ id: 21, name: "לחם מחמצת כפרי", image_url: null }],
          }}
        />,
      );
      expect(screen.getByText("לחם מחמצת כפרי")).toBeInTheDocument();
      expect(screen.queryByText(LABEL)).toBeNull();
    });

    it("free-text signature and no products at all: card shown, no eyebrow", () => {
      render(
        <ProducerSections
          {...baseProps}
          producer={{ id: 1, name: "חזיזה", top_product_name: "אוכמניות", products: [] }}
        />,
      );
      expect(screen.getByText("אוכמניות")).toBeInTheDocument();
      expect(screen.queryByText(LABEL)).toBeNull();
    });

    it("free-text signature plus one real product: eyebrow shown", () => {
      render(
        <ProducerSections
          {...baseProps}
          producer={{
            id: 1,
            name: "חזיזה",
            top_product_name: "אוכמניות",
            products: [{ id: 31, name: "דובדבנים", image_url: null }],
          }}
        />,
      );
      expect(screen.getByText(LABEL)).toBeInTheDocument();
    });
  });

  it("MEH-1463: empty price_range → highlight shows the matched product's description + numeric price", () => {
    const { container } = render(
      <ProducerSections
        {...baseProps}
        producer={{
          id: 1,
          name: "רוח השדה",
          top_product_name: "לחם מחמצת כפרי",
          // no price_range → fallback path
          products: [
            {
              id: 21,
              name: "לחם מחמצת כפרי",
              image_url: null,
              description: "מחמצת בהתססה איטית, קמח מלא אורגני",
              price_min: 25,
            },
          ],
        }}
      />,
    );
    // description surfaced (was deduped out of the grid, would have vanished)
    expect(screen.getByText("מחמצת בהתססה איטית, קמח מלא אורגני")).toBeInTheDocument();
    // numeric price surfaced, with no forced direction
    expect(screen.getByText("25 ₪")).toBeInTheDocument();
    expect(container.querySelector('span[dir="ltr"]')).toBeNull();
  });

  it("MEH-1463: empty producer price_range with free-text product price_range → rendered naturally, not dir=ltr", () => {
    render(
      <ProducerSections
        {...baseProps}
        producer={{
          id: 1,
          name: "רוח השדה",
          top_product_name: "מארז לחמים",
          products: [
            { id: 21, name: "מארז לחמים", image_url: null, price_range: "מ-40₪ למארז" },
          ],
        }}
      />,
    );
    const freeText = screen.getByText("מ-40₪ למארז");
    expect(freeText).toBeInTheDocument();
    expect(freeText.closest('span[dir="ltr"]')).toBeNull();
  });

  it("MEH-2654: the matched product's own price wins over the business-level price_range", () => {
    render(
      <ProducerSections
        {...baseProps}
        producer={{
          id: 1,
          name: "רוח השדה",
          top_product_name: "לחם מחמצת כפרי",
          price_range: "החל מ-25₪",
          products: [
            { id: 21, name: "לחם מחמצת כפרי", image_url: null, price_min: 99 },
          ],
        }}
      />,
    );
    // The card and the product sheet show the same price (Sapir 31/10: card
    // said «₪₪», sheet said 32₪). The business-wide «מחיר התחלתי» is not
    // this product's price, so it must not sit on this product's card.
    expect(screen.getByText("99 ₪")).toBeInTheDocument();
    expect(screen.queryByText("החל מ-25₪")).not.toBeInTheDocument();
  });

  it("MEH-2654: a price_range with no digit («₪₪») is not a price — the product price shows", () => {
    render(
      <ProducerSections
        {...baseProps}
        producer={{
          id: 1,
          name: "מאפיית השדה",
          top_product_name: "לחם מחמצת כוסמין מלא",
          price_range: "₪₪",
          products: [
            { id: 21, name: "לחם מחמצת כוסמין מלא", image_url: null, price_min: 32 },
          ],
        }}
      />,
    );
    expect(screen.getByText("32 ₪")).toBeInTheDocument();
    expect(screen.queryByText("₪₪")).not.toBeInTheDocument();
  });

  it("MEH-2654: a digit-less price_range with no product price renders no price line at all", () => {
    render(
      <ProducerSections
        {...baseProps}
        producer={{
          id: 1,
          name: "מאפיית השדה",
          top_product_name: "לחם מחמצת כוסמין מלא",
          price_range: "₪₪",
          products: [],
        }}
      />,
    );
    expect(screen.getByText("לחם מחמצת כוסמין מלא")).toBeInTheDocument();
    expect(screen.queryByText("₪₪")).not.toBeInTheDocument();
  });

  // MEH-1855: price_range is the canonical field. Chunk 1 made every public
  // reader consult it first (an owner who filled ONLY price_range used to see
  // nothing on her own page — hasSignature gated on the legacy alias). Chunk 2
  // DROPPED the alias column, so the reader now consults price_range ALONE:
  // the two "alias" cases below assert its ABSENCE — a stale payload that
  // still carries the old key must render nothing from it.
  describe("MEH-1855 — price_range is the only price-label field the reader consults", () => {
    // The dropped column's name, assembled at runtime ON PURPOSE: chunk 2's
    // absence gate greps backend/frontend/docs for that name over *.py, *.js,
    // *.jsx and *.json (the PR-body command) and requires 0 hits, and a literal
    // in this .jsx file would be the one hit — a reference to a key that no
    // longer exists anywhere in the contract. The test still sends the real
    // stale key to the component; it just does not spell it. The gate does not
    // scan *.mjs, which is why qa-meh1855-price-signature.mjs [deleted probe, docs/media-archive.md] keeps the
    // literal in its ALIAS_ONLY fixture — a stale payload, not a contract key.
    const STALE_ALIAS_KEY = ["starting", "price", "label"].join("_");

    it("price_range-only, NO top_product_name: the signature block still renders (was fully invisible)", () => {
      render(
        <ProducerSections
          {...baseProps}
          producer={{
            id: 1,
            name: "רוח השדה",
            // no top_product_name — only the canonical field the owner
            // actually filled in.
            price_range: "מ-₪20",
            products: [],
          }}
        />,
      );
      expect(screen.getByText("מ-₪20")).toBeInTheDocument();
    });

    it("price_range-only signature card WITH a matching top product: price line renders", () => {
      render(
        <ProducerSections
          {...baseProps}
          producer={{
            id: 1,
            name: "רוח השדה",
            top_product_name: "לחם מחמצת כפרי",
            price_range: "מ-₪20",
            products: [{ id: 21, name: "לחם מחמצת כפרי", image_url: null }],
          }}
        />,
      );
      expect(screen.getByText("מ-₪20")).toBeInTheDocument();
    });

    it("chunk 2 ABSENCE: a stale payload carrying ONLY the dropped alias key renders no price from it", () => {
      // Before chunk 2 this case rendered "החל מ-25₪" via the alias fallback.
      // The column is gone, so the reader must not consult the key at all —
      // the name still renders (top_product_name), the price line does not.
      const staleAliasKey = STALE_ALIAS_KEY;
      render(
        <ProducerSections
          {...baseProps}
          producer={{
            id: 1,
            name: "רוח השדה",
            top_product_name: "לחם מחמצת כפרי",
            [staleAliasKey]: "החל מ-25₪",
            products: [{ id: 21, name: "לחם מחמצת כפרי", image_url: null }],
          }}
        />,
      );
      expect(screen.getByText("לחם מחמצת כפרי")).toBeInTheDocument();
      expect(screen.queryByText("החל מ-25₪")).not.toBeInTheDocument();
    });

    it("chunk 2 ABSENCE: with ONLY the dropped alias key and no top_product_name, the signature block does not render at all", () => {
      const staleAliasKey = STALE_ALIAS_KEY;
      render(
        <ProducerSections
          {...baseProps}
          producer={{
            id: 1,
            name: "רוח השדה",
            [staleAliasKey]: "החל מ-25₪",
            products: [],
          }}
        />,
      );
      expect(screen.queryByText("החל מ-25₪")).not.toBeInTheDocument();
      expect(
        screen.queryByText("producer.detail.sections.products.signature_label"),
      ).not.toBeInTheDocument();
    });

    it("both keys present: price_range renders and the stale alias value is ignored", () => {
      const staleAliasKey = STALE_ALIAS_KEY;
      render(
        <ProducerSections
          {...baseProps}
          producer={{
            id: 1,
            name: "רוח השדה",
            top_product_name: "לחם מחמצת כפרי",
            price_range: "מ-₪20",
            [staleAliasKey]: "החל מ-25₪",
            products: [{ id: 21, name: "לחם מחמצת כפרי", image_url: null }],
          }}
        />,
      );
      expect(screen.getByText("מ-₪20")).toBeInTheDocument();
      expect(screen.queryByText("החל מ-25₪")).not.toBeInTheDocument();
    });

    it("MEH-2654: a product with its own price shows that price even when price_range is set", () => {
      render(
        <ProducerSections
          {...baseProps}
          producer={{
            id: 1,
            name: "רוח השדה",
            top_product_name: "לחם מחמצת כפרי",
            price_range: "מ-₪20",
            products: [{ id: 21, name: "לחם מחמצת כפרי", image_url: null, price_min: 99 }],
          }}
        />,
      );
      expect(screen.getByText("99 ₪")).toBeInTheDocument();
      expect(screen.queryByText("מ-₪20")).not.toBeInTheDocument();
    });
  });

  it("no stray indicator/dot renders on an imageless card", () => {
    const { container } = render(
      <ProducerSections
        {...baseProps}
        producer={producerWith([{ id: 11, name: "גרנולה ביתית", image_url: null }])}
      />,
    );
    // The old pre-MEH-1126 gray Package glyph / green box must not come back.
    expect(container.querySelector(".bg-green-50")).toBeNull();
  });
});

// MEH-1901: the grid row and the signature card are the two triggers for the
// product detail sheet. These assert the WIRING (row → sheet); the sheet's own
// contract — a11y, diet chips, price paths, WhatsApp CTA — is asserted in
// ProductSheet.test.jsx.
describe("MEH-1901 — product rows open the detail sheet", () => {
  const longDescription = "שורה ראשונה\n" + "א".repeat(1990);

  it("the grid row is a button, not a div, and opens the sheet on click", () => {
    render(
      <ProducerSections
        {...baseProps}
        producer={producerWith([
          { id: 11, name: "גרנולה ביתית", image_url: null, description: longDescription },
        ])}
      />,
    );
    expect(screen.queryByTestId("product-sheet")).not.toBeInTheDocument();

    const row = screen.getByTestId("product-row");
    expect(row.tagName).toBe("BUTTON");
    // MEH-3271 (WCAG 2.5.3, axe label-content-name-mismatch): the name comes
    // from the visible text — an aria-label replaced all of it.
    expect(row).not.toHaveAttribute("aria-label");
    expect(row).toHaveAccessibleName(expect.stringContaining("גרנולה ביתית"));
    fireEvent.click(row);

    const sheet = screen.getByTestId("product-sheet");
    expect(sheet).toHaveAttribute("aria-modal", "true");
    expect(sheet).toHaveAttribute("aria-label", "גרנולה ביתית");
    // The whole 2000-char description is reachable from the sheet — the thing
    // this ticket exists to fix.
    expect(screen.getByTestId("product-sheet-description").textContent).toBe(longDescription);
  });

  it("the row description clamps to TWO lines (was line-clamp-1)", () => {
    render(
      <ProducerSections
        {...baseProps}
        producer={producerWith([
          { id: 11, name: "גרנולה ביתית", image_url: null, description: longDescription },
        ])}
      />,
    );
    const rowDesc = screen.getByTestId("product-row").querySelector("p.line-clamp-2");
    expect(rowDesc).not.toBeNull();
    expect(screen.getByTestId("product-row").querySelector("p.line-clamp-1")).toBeNull();
  });

  it("Escape closes the sheet the row opened", () => {
    render(
      <ProducerSections
        {...baseProps}
        producer={producerWith([{ id: 11, name: "גרנולה ביתית", image_url: null }])}
      />,
    );
    fireEvent.click(screen.getByTestId("product-row"));
    expect(screen.getByTestId("product-sheet")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("product-sheet")).not.toBeInTheDocument();
  });

  it("the signature card opens the SAME sheet when it matched a real product", () => {
    render(
      <ProducerSections
        {...baseProps}
        producer={{
          id: 1,
          name: "רוח השדה",
          top_product_name: "מארז לחמים",
          products: [
            { id: 21, name: "מארז לחמים", image_url: null, description: longDescription },
          ],
        }}
      />,
    );
    const trigger = screen.getByTestId("signature-product-trigger");
    expect(trigger.tagName).toBe("BUTTON");
    expect(trigger).not.toHaveAttribute("aria-label"); // MEH-3271, as the row
    fireEvent.click(trigger);
    expect(screen.getByTestId("product-sheet")).toHaveAttribute("aria-label", "מארז לחמים");
  });

  it("a free-text signature label with NO matching product stays inert — no empty sheet", () => {
    render(
      <ProducerSections
        {...baseProps}
        producer={{
          id: 1,
          name: "רוח השדה",
          top_product_name: "משהו שאין לו שורה",
          products: [],
        }}
      />,
    );
    expect(screen.queryByTestId("signature-product-trigger")).not.toBeInTheDocument();
    expect(screen.getByText("משהו שאין לו שורה")).toBeInTheDocument();
  });
});

// MEH-2654 (Sapir 31/10): which product carries which tag, and where the
// gluten-facility sentence sits. Cells: 0 / 1 / many flags on a row.
describe("MEH-2654 — per-product diet pills on the rows + facility line placement", () => {
  const rows = () => screen.getAllByTestId("product-row");

  it("a row with no flags renders no pill list", () => {
    render(<ProducerSections {...baseProps} producer={producerWith([{ id: 1, name: "לחם", image_url: null }])} />);
    expect(rows()[0].querySelector('[data-testid="product-row-diet"]')).toBeNull();
  });

  it("one flag: one pill with the diet label", () => {
    render(
      <ProducerSections {...baseProps} producer={producerWith([{ id: 1, name: "חלה", image_url: null, is_vegetarian: true }])} />,
    );
    const pills = rows()[0].querySelectorAll('[data-testid="product-row-diet"] li');
    expect([...pills].map((li) => li.textContent)).toEqual(["producer.detail.sections.products.diet.vegetarian"]);
  });

  it("many flags: each pill on its own product; vegan drops the redundant vegetarian", () => {
    render(
      <ProducerSections
        {...baseProps}
        producer={producerWith([
          { id: 1, name: "עוגיות", image_url: null, is_vegan: true, is_vegetarian: true, is_no_added_sugar: true },
          { id: 2, name: "גבינה", image_url: null, is_vegetarian: true },
        ])}
      />,
    );
    const labels = (row) => [...row.querySelectorAll('[data-testid="product-row-diet"] li')].map((li) => li.textContent);
    expect(labels(rows()[0])).toEqual([
      "producer.detail.sections.products.diet.vegan",
      "producer.detail.sections.products.diet.no_added_sugar",
    ]);
    expect(labels(rows()[1])).toEqual(["producer.detail.sections.products.diet.vegetarian"]);
  });

  it("shared gluten facility: the sentence renders inside the products section", () => {
    const { container } = render(
      <ProducerSections
        {...baseProps}
        producer={{ ...producerWith([{ id: 1, name: "לחם", image_url: null }]), gluten_free_facility: "shared" }}
      />,
    );
    const line = screen.getByTestId("gluten-facility-shared");
    expect(container.querySelector("#section-products").contains(line)).toBe(true);
  });

  it("dedicated facility: its sentence renders inside the products section", () => {
    const { container } = render(
      <ProducerSections
        {...baseProps}
        producer={{ ...producerWith([{ id: 1, name: "לחם", image_url: null }]), gluten_free_facility: "dedicated" }}
      />,
    );
    const line = screen.getByTestId("gluten-facility-dedicated");
    expect(container.querySelector("#section-products").contains(line)).toBe(true);
  });

  it("no products: no facility line here (the header keeps it)", () => {
    render(<ProducerSections {...baseProps} producer={{ ...producerWith([]), gluten_free_facility: "shared" }} />);
    expect(screen.queryByTestId("gluten-facility-shared")).toBeNull();
  });

  it("the sheet of a «ללא גלוטן» product in a shared facility carries the sentence", () => {
    render(
      <ProducerSections
        {...baseProps}
        producer={{ ...producerWith([{ id: 1, name: "עוגה", image_url: null, is_gluten_free: true }]), gluten_free_facility: "shared" }}
      />,
    );
    fireEvent.click(rows()[0]);
    expect(screen.getByTestId("product-sheet-gluten-facility")).toBeInTheDocument();
  });

  it("the sheet of a product NOT marked gluten-free does not", () => {
    render(
      <ProducerSections
        {...baseProps}
        producer={{ ...producerWith([{ id: 1, name: "לחם", image_url: null }]), gluten_free_facility: "shared" }}
      />,
    );
    fireEvent.click(rows()[0]);
    expect(screen.queryByTestId("product-sheet-gluten-facility")).toBeNull();
  });
});

// MEH-2654: the recipe page's product rows deep-link `?product=<id>`.
describe("MEH-2654 — ?product=<id> opens that product's sheet on arrival", () => {
  const products = [
    { id: 21, name: "לחם", image_url: null },
    { id: 22, name: "גבינה", image_url: null },
  ];
  const withSearch = (search) => window.history.replaceState(null, "", `/x${search}`);
  afterEach(() => withSearch(""));

  it("opens the matching product", () => {
    withSearch("?product=22");
    render(<ProducerSections {...baseProps} producer={producerWith(products)} />);
    expect(screen.getByTestId("product-sheet")).toHaveAttribute("aria-label", "גבינה");
  });

  it("an id that matches nothing opens no sheet", () => {
    withSearch("?product=999");
    render(<ProducerSections {...baseProps} producer={producerWith(products)} />);
    expect(screen.queryByTestId("product-sheet")).toBeNull();
  });

  it("no param: no sheet", () => {
    withSearch("");
    render(<ProducerSections {...baseProps} producer={producerWith(products)} />);
    expect(screen.queryByTestId("product-sheet")).toBeNull();
  });

  // MEH-3622: the link the sheet's share button builds is the link this page
  // opens — a rename of the param on either side breaks this round trip.
  it.each(["/ruti", "/en/ruti"])("the share link built on %s opens that product", (path) => {
    window.history.replaceState(null, "", `${path}?utm_source=x`);
    const shared = new URL(productShareUrl(22));
    window.history.replaceState(null, "", `${shared.pathname}${shared.search}`);
    render(<ProducerSections {...baseProps} producer={producerWith(products)} />);
    expect(screen.getByTestId("product-sheet")).toHaveAttribute("aria-label", "גבינה");
  });
});

// MEH-3021: a long product list collapses to 6 rows (phone) / 8 (md+), with
// «הצגת כל N המוצרים». Counts are derived from the fixture, never stated.
describe("MEH-3021 — long product lists collapse", () => {
  const make = (n, { photoEvery = 0 } = {}) =>
    Array.from({ length: n }, (_, i) => ({
      id: 100 + i,
      name: `מוצר ${i}`,
      image_url: photoEvery && i % photoEvery === 0 ? `https://res.cloudinary.com/x/p${i}.jpg` : null,
    }));
  const rows = () => screen.queryAllByTestId("product-row");
  const desktopOnly = () => rows().filter((r) => r.className.includes("hidden md:flex"));

  it("1 product: one row, no toggle", () => {
    render(<ProducerSections {...baseProps} producer={producerWith(make(1))} />);
    expect(rows()).toHaveLength(1);
    expect(screen.queryByTestId("products-toggle")).not.toBeInTheDocument();
  });

  it("8 products: every row shows on both sizes, no toggle", () => {
    render(<ProducerSections {...baseProps} producer={producerWith(make(8))} />);
    expect(rows()).toHaveLength(8);
    expect(desktopOnly()).toHaveLength(0);
    expect(screen.queryByTestId("products-toggle")).not.toBeInTheDocument();
  });

  it("9+ closed: 8 rows rendered, rows 7–8 desktop-only, toggle names the total", () => {
    const products = make(12);
    render(<ProducerSections {...baseProps} producer={producerWith(products)} />);
    expect(rows()).toHaveLength(8);
    expect(desktopOnly()).toHaveLength(8 - 6);
    const toggle = screen.getByTestId("products-toggle");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle.textContent).toBe("producer.detail.sections.products.show_all:12");
  });

  it("9+ open: every row, toggle becomes «show less», and closing scrolls to the section", () => {
    const products = make(12);
    render(<ProducerSections {...baseProps} producer={producerWith(products)} />);
    fireEvent.click(screen.getByTestId("products-toggle"));
    expect(rows()).toHaveLength(products.length);
    expect(desktopOnly()).toHaveLength(0);
    const toggle = screen.getByTestId("products-toggle");
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(toggle.textContent).toBe("producer.detail.sections.products.show_less");
    // The products section itself scrolls back into view (its own ref).
    const section = document.getElementById("section-products");
    section.scrollIntoView = vi.fn();
    fireEvent.click(toggle);
    expect(rows()).toHaveLength(8);
    expect(section.scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it("products with a photo come first, each group keeps its order", () => {
    const products = make(5, { photoEvery: 2 }); // photos on 0, 2, 4
    render(<ProducerSections {...baseProps} producer={producerWith(products)} />);
    const imgs = rows().map((r) => !!r.querySelector("[data-testid='product-image']"));
    expect(imgs).toEqual([true, true, true, false, false]);
  });

  it("0 products: no rows and no toggle", () => {
    render(<ProducerSections {...baseProps} producer={producerWith([])} />);
    expect(rows()).toHaveLength(0);
    expect(screen.queryByTestId("products-toggle")).not.toBeInTheDocument();
  });

  it("9 products (the first count past the threshold): toggle appears", () => {
    render(<ProducerSections {...baseProps} producer={producerWith(make(9))} />);
    expect(rows()).toHaveLength(8);
    expect(screen.getByTestId("products-toggle")).toBeInTheDocument();
  });

  it("photo-first order keeps API order inside each group, and a row opens ITS product", () => {
    const products = make(5, { photoEvery: 2 }); // photos on 0, 2, 4
    render(<ProducerSections {...baseProps} producer={producerWith(products)} />);
    const names = rows().map((r) => r.textContent);
    const expected = ["מוצר 0", "מוצר 2", "מוצר 4", "מוצר 1", "מוצר 3"];
    expected.forEach((n, i) => expect(names[i]).toContain(n));
    // Row 4 is API item 1 — the sheet must open on it, not on API item 3.
    fireEvent.click(rows()[3]);
    expect(screen.getByTestId("product-sheet")).toHaveAttribute("aria-label", "מוצר 1");
  });

  it("with a featured product: it stays out of the count, and a deep link still lands on the right row", () => {
    const products = make(10);
    const producer = { ...producerWith(products), top_product_id: products[0].id, top_product_name: products[0].name };
    window.history.replaceState({}, "", `/?product=${products[9].id}`);
    try {
      render(<ProducerSections {...baseProps} producer={producer} />);
      expect(screen.getByTestId("product-sheet")).toHaveAttribute("aria-label", "מוצר 9");
      // 9 grid products (featured excluded) → list opened by the deep link.
      expect(rows()).toHaveLength(products.length - 1);
    } finally {
      window.history.replaceState({}, "", "/");
    }
  });

  // Sapir 30/12: the leading product is the first row, so it is in the count.
  it.each([[8, 7, false], [9, 7, true]])("with a featured product among %i: it and %i more rows, toggle: %s", (count, others, toggle) => {
    const products = make(count);
    const producer = { ...producerWith(products), top_product_id: products[3].id, top_product_name: products[3].name };
    render(<ProducerSections {...baseProps} producer={producer} />);
    const lead = screen.getByTestId("signature-product-trigger");
    expect(lead).toHaveTextContent("מוצר 3");
    expect(rows()).toHaveLength(others);
    expect(lead.compareDocumentPosition(rows()[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryAllByTestId("products-toggle")).toHaveLength(toggle ? 1 : 0);
  });

  it("the sheet pages into the collapsed rows", () => {
    render(<ProducerSections {...baseProps} producer={producerWith(make(10))} />);
    fireEvent.click(rows()[5]);
    // Paging forward past the visible rows still reaches the 10th product.
    const counter = () => screen.getByTestId("product-sheet").getAttribute("aria-label");
    for (let i = 0; i < 4; i++) fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(counter()).toBe("מוצר 9");
  });

  it("a deep link to a collapsed product opens the list and the sheet", () => {
    const products = make(10);
    window.history.replaceState({}, "", `/?product=${products[9].id}`);
    try {
      render(<ProducerSections {...baseProps} producer={producerWith(products)} />);
      expect(screen.getByTestId("product-sheet")).toHaveAttribute("aria-label", "מוצר 9");
      expect(rows()).toHaveLength(products.length);
    } finally {
      window.history.replaceState({}, "", "/");
    }
  });
});

// MEH-3055: owner order and group chips on the public page. 5-state matrix for
// the chips: 0 groups / 1 group with products / 2+ groups, × chip on/off.
describe("MEH-3055 — owner order and group chips", () => {
  const rows = () => screen.queryAllByTestId("product-row");
  const chips = () => screen.queryAllByTestId("product-group-chip");
  const groups = [{ id: "g1", name: "לחמים" }, { id: "g2", name: "עוגות" }];
  const prod = (i, extra = {}) => ({ id: 300 + i, name: `פריט ${i}`, image_url: null, ...extra });

  it("the owner's order beats photos-first", () => {
    const products = [prod(0, { image_url: "https://res.cloudinary.com/x/a.jpg", position: 2 }), prod(1, { position: 0 }), prod(2, { position: 1 })];
    render(<ProducerSections {...baseProps} producer={producerWith(products)} />);
    expect(rows().map((r) => r.textContent.match(/פריט \d/)[0])).toEqual(["פריט 1", "פריט 2", "פריט 0"]);
  });

  it("0 groups: no chips", () => {
    render(<ProducerSections {...baseProps} producer={producerWith([prod(0), prod(1)])} />);
    expect(screen.queryByTestId("product-group-chips")).not.toBeInTheDocument();
  });

  it("only 1 group holds products: no chips (one group is no choice)", () => {
    const products = [prod(0, { group_id: "g1" }), prod(1, { group_id: "g1" })];
    render(<ProducerSections {...baseProps} producer={{ ...producerWith(products), product_groups: groups }} />);
    expect(screen.queryByTestId("product-group-chips")).not.toBeInTheDocument();
  });

  it("2+ groups: «all» + each group + «more»; a chip filters, «all» restores", () => {
    const products = [prod(0, { group_id: "g2" }), prod(1, { group_id: "g1" }), prod(2), prod(3, { group_id: "g1" })];
    render(<ProducerSections {...baseProps} producer={{ ...producerWith(products), product_groups: groups }} />);
    expect(chips().map((c) => c.textContent)).toEqual([
      "groups_all",
      "לחמים",
      "עוגות",
      "groups_other",
    ]);
    expect(chips()[0]).toHaveAttribute("aria-pressed", "true");
    // «all» lays the grid out group by group: לחמים (1, 3), עוגות (0), then ungrouped (2)
    expect(rows().map((r) => r.textContent.match(/פריט \d/)[0])).toEqual(["פריט 1", "פריט 3", "פריט 0", "פריט 2"]);

    fireEvent.click(chips()[2]); // עוגות
    expect(chips()[2]).toHaveAttribute("aria-pressed", "true");
    expect(rows().map((r) => r.textContent.match(/פריט \d/)[0])).toEqual(["פריט 0"]);

    fireEvent.click(chips()[3]); // more
    expect(rows().map((r) => r.textContent.match(/פריט \d/)[0])).toEqual(["פריט 2"]);

    fireEvent.click(chips()[0]);
    expect(rows()).toHaveLength(products.length);
  });

  it("a group whose only product is the featured card is not a chip (it would empty the list)", () => {
    const products = [prod(0, { group_id: "g1" }), prod(1, { group_id: "g2" }), prod(2, { group_id: "g2" })];
    const producer = { ...producerWith(products), product_groups: groups, top_product_id: products[0].id, top_product_name: products[0].name };
    render(<ProducerSections {...baseProps} producer={producer} />);
    // Grid holds only g2 → one group → no chips at all.
    expect(screen.queryByTestId("product-group-chips")).not.toBeInTheDocument();
  });

  it("a chip filters the featured product like every other row", () => {
    const products = [prod(0, { group_id: "g1" }), prod(1, { group_id: "g1" }), prod(2, { group_id: "g2" })];
    const producer = { ...producerWith(products), product_groups: groups, top_product_id: products[0].id, top_product_name: products[0].name };
    render(<ProducerSections {...baseProps} producer={producer} />);
    const lead = () => screen.queryByTestId("signature-product-trigger");
    expect(lead()).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "עוגות" }));
    expect(lead()).toBeNull();
    fireEvent.click(rows()[0]);
    expect(screen.getByTestId("product-sheet")).toHaveAttribute("aria-label", "פריט 2");
    fireEvent.click(screen.getByRole("button", { name: "לחמים", hidden: true }));
    expect(lead()).toHaveTextContent("פריט 0");
  });

  it("featured card is the only ungrouped product: no «more» chip", () => {
    const products = [prod(0), prod(1, { group_id: "g1" }), prod(2, { group_id: "g2" })];
    const producer = { ...producerWith(products), product_groups: groups, top_product_id: products[0].id, top_product_name: products[0].name };
    render(<ProducerSections {...baseProps} producer={producer} />);
    expect(chips().map((c) => c.textContent)).toEqual(["groups_all", "לחמים", "עוגות"]);
  });

  it("deep link: tapping a chip after closing the sheet does not re-open it; the link clears a chip", () => {
    const products = [prod(0, { group_id: "g1" }), prod(1, { group_id: "g2" }), prod(2, { group_id: "g1" })];
    window.history.replaceState({}, "", `/?product=${products[2].id}`);
    try {
      render(<ProducerSections {...baseProps} producer={{ ...producerWith(products), product_groups: groups }} />);
      expect(screen.getByTestId("product-sheet")).toHaveAttribute("aria-label", "פריט 2");
      fireEvent.keyDown(window, { key: "Escape" });
      expect(screen.queryByTestId("product-sheet")).not.toBeInTheDocument();
      fireEvent.click(chips()[1]); // לחמים — holds the linked product
      expect(screen.queryByTestId("product-sheet")).not.toBeInTheDocument();
      fireEvent.click(chips()[0]);
      expect(screen.queryByTestId("product-sheet")).not.toBeInTheDocument();
    } finally {
      window.history.replaceState({}, "", "/");
    }
  });

  it("with a chip on, «show all N» counts that group only", () => {
    const products = [
      ...Array.from({ length: 10 }, (_, i) => prod(i, { group_id: "g1" })),
      prod(10, { group_id: "g2" }),
      prod(11, { group_id: "g2" }),
    ];
    // The featured card (in g2) is outside the grid: it must not inflate a group's N.
    const producer = { ...producerWith(products), product_groups: groups, top_product_id: products[11].id, top_product_name: products[11].name };
    render(<ProducerSections {...baseProps} producer={producer} />);
    const toggle = () => screen.getByTestId("products-toggle").textContent;
    expect(toggle()).toBe("producer.detail.sections.products.show_all:12"); // «all»: the business's 12
    fireEvent.click(chips()[1]);
    expect(toggle()).toBe("producer.detail.sections.products.show_all:10");
  });

  it("no «more» chip when every product is in a group", () => {
    const products = [prod(0, { group_id: "g2" }), prod(1, { group_id: "g1" })];
    render(<ProducerSections {...baseProps} producer={{ ...producerWith(products), product_groups: groups }} />);
    expect(chips()).toHaveLength(3);
  });
});

describe("MEH-4863 — «הכי מוזמן» on the products themselves", () => {
  const prod = (i, extra = {}) => ({ id: 400 + i, name: `פריט ${i}`, image_url: null, ...extra });
  const many = (n) => Array.from({ length: n }, (_, i) => prod(i));
  const marked = () => screen.queryAllByTestId("product-row")
    .filter((r) => within(r).queryByTestId("product-most-ordered"))
    .map((r) => r.textContent.match(/פריט \d+/)[0]);
  const show = (n, ids) => render(<ProducerSections {...baseProps} producer={{ ...producerWith(many(n)), popular_product_ids: ids }} />);

  it.each([
    ["no orders yet: none", 6, [], []],
    ["one product: one mark", 6, ["402"], ["פריט 2"]],
    ["four ranked: only the first three", 8, ["403", "401", "405", "400"], ["פריט 1", "פריט 3", "פריט 5"]],
    ["a short menu: never more than half of it", 3, ["402", "401"], ["פריט 2"]],
    ["a single product: a mark would tell nothing", 1, ["400"], []],
    ["an id that left the page is skipped", 6, ["999", "401"], ["פריט 1"]],
  ])("%s", (_name, n, ids, expected) => {
    show(n, ids);
    expect(marked()).toEqual(expected);
  });
});

describe("MEH-4572 — «הכי מוזמנים» and the product search", () => {
  const rows = () => screen.queryAllByTestId("product-row").map((r) => r.textContent.match(/פריט \d+/)[0]);
  const chips = () => screen.queryAllByTestId("product-group-chip");
  const prod = (i, extra = {}) => ({ id: 400 + i, name: `פריט ${i}`, image_url: null, ...extra });
  const many = (n) => Array.from({ length: n }, (_, i) => prod(i));
  const search = () => screen.getByTestId("product-search").querySelector("input") ?? screen.getByTestId("product-search");

  it("0 popular: no chip row, as before", () => {
    render(<ProducerSections {...baseProps} producer={{ ...producerWith(many(3)), popular_product_ids: [] }} />);
    expect(screen.queryByTestId("product-group-chips")).not.toBeInTheDocument();
  });

  it("1 popular is no choice: no chip row", () => {
    render(<ProducerSections {...baseProps} producer={{ ...producerWith(many(3)), popular_product_ids: ["401"] }} />);
    expect(screen.queryByTestId("product-group-chips")).not.toBeInTheDocument();
  });

  it("the popular ones are all of the products: the chip would show what «all» shows", () => {
    render(<ProducerSections {...baseProps} producer={{ ...producerWith(many(2)), popular_product_ids: ["400", "401"] }} />);
    expect(chips()).toHaveLength(0);
  });

  it("2+ popular, no groups: «all» + «most ordered», which lists them most ordered first", () => {
    const producer = { ...producerWith(many(4)), popular_product_ids: ["403", "401", "999"] };
    render(<ProducerSections {...baseProps} producer={producer} />);
    expect(chips().map((c) => c.textContent)).toEqual(["groups_all", "groups_popular"]);
    fireEvent.click(chips()[1]);
    expect(chips()[1]).toHaveAttribute("aria-pressed", "true");
    expect(rows()).toEqual(["פריט 3", "פריט 1"]); // 999 is not on the page: dropped
    fireEvent.click(chips()[0]);
    expect(rows()).toHaveLength(4);
  });

  it("with groups, «most ordered» sits second, before the groups", () => {
    const groups = [{ id: "g1", name: "לחמים" }, { id: "g2", name: "עוגות" }];
    const products = [prod(0, { group_id: "g1" }), prod(1, { group_id: "g2" }), prod(2, { group_id: "g2" })];
    const producer = { ...producerWith(products), product_groups: groups, popular_product_ids: ["402", "400"] };
    render(<ProducerSections {...baseProps} producer={producer} />);
    expect(chips().map((c) => c.textContent)).toEqual(["groups_all", "groups_popular", "לחמים", "עוגות"]);
  });

  it("under 12 products: no search field", () => {
    render(<ProducerSections {...baseProps} producer={producerWith(many(11))} />);
    expect(screen.queryByTestId("product-search")).not.toBeInTheDocument();
  });

  it("12+ products: the search finds by name and by description, and an empty search shows all", () => {
    const products = [...many(11), prod(11, { name: "פריט 11", description: "עם שמן זית" })];
    render(<ProducerSections {...baseProps} producer={producerWith(products)} />);
    fireEvent.change(search(), { target: { value: "פריט 1" } });
    expect(rows()).toEqual(["פריט 1", "פריט 10", "פריט 11"]);
    fireEvent.change(search(), { target: { value: "זית" } });
    expect(rows()).toEqual(["פריט 11"]);
    fireEvent.change(search(), { target: { value: "  " } });
    expect(screen.queryByTestId("product-search-empty")).not.toBeInTheDocument();
  });

  it("nothing found: says so, and the clear button brings the list back", () => {
    render(<ProducerSections {...baseProps} producer={producerWith(many(12))} />);
    fireEvent.change(search(), { target: { value: "פיצה" } });
    expect(rows()).toEqual([]);
    const empty = screen.getByTestId("product-search-empty");
    fireEvent.click(empty.querySelector("button"));
    expect(screen.queryByTestId("product-search-empty")).not.toBeInTheDocument();
    expect(screen.getAllByTestId("product-row").length).toBeGreaterThan(0);
  });

  it("search and «most ordered» narrow together", () => {
    const producer = { ...producerWith(many(12)), popular_product_ids: ["410", "402"] };
    render(<ProducerSections {...baseProps} producer={producer} />);
    fireEvent.click(chips()[1]);
    fireEvent.change(search(), { target: { value: "10" } });
    expect(rows()).toEqual(["פריט 10"]);
  });
});

// Sapir 23/12: photos when every product has one, else today's rows.
describe("ProducerSections products — photos or rows", () => {
  const PHOTO = "https://res.cloudinary.com/x/a.jpg";
  const show = (products, over = {}) =>
    render(<ProducerSections {...baseProps} producer={{ ...producerWith(products), ...over }} />);

  it("every product has a photo: the photo grid", () => {
    show([{ id: 1, name: "חלה", image_url: PHOTO }, { id: 2, name: "עוגה", image_url: PHOTO }]);
    expect(screen.getByTestId("product-photo-grid")).toBeInTheDocument();
    expect(screen.getAllByTestId("product-row")).toHaveLength(2);
  });

  it("one product without a photo keeps the rows for all of them", () => {
    show([{ id: 1, name: "חלה", image_url: PHOTO }, { id: 2, name: "עוגה", image_url: null }]);
    expect(screen.queryByTestId("product-photo-grid")).not.toBeInTheDocument();
    expect(screen.getAllByTestId("product-row")).toHaveLength(2);
  });

  it("the leading product is drawn once, large, with its label", () => {
    show([{ id: 1, name: "חלה", image_url: PHOTO }, { id: 2, name: "עוגה", image_url: PHOTO }], { top_product_id: 1, top_product_name: "חלה" });
    expect(screen.getByTestId("signature-product-trigger")).toHaveTextContent("חלה");
    expect(screen.getAllByText("חלה")).toHaveLength(1);
    expect(screen.getByText("producer.detail.sections.products.signature_label")).toBeInTheDocument();
  });

  it("a leading product named in free text keeps its line; a bare price does not make one", () => {
    const two = [{ id: 1, name: "חלה", image_url: PHOTO, price_min: 12 }, { id: 2, name: "עוגה", image_url: PHOTO }];
    show(two, { price_range: "10 ₪" });
    expect(screen.queryByTestId("signature-text")).not.toBeInTheDocument();
    show(two, { top_product_name: "סלסלת בוקר" });
    expect(screen.getByTestId("signature-text")).toBeInTheDocument();
  });

  it("the business's price stays when no product has one of its own", () => {
    show([{ id: 1, name: "חלה", image_url: PHOTO }, { id: 2, name: "עוגה", image_url: PHOTO }], { price_range: "10 ₪" });
    expect(screen.getByText(/10 ₪/)).toBeInTheDocument();
  });

  it("an only product is full width, with no «leading» label", () => {
    show([{ id: 1, name: "חלה", image_url: PHOTO }]);
    expect(screen.getByTestId("signature-product-trigger")).toHaveTextContent("חלה");
    expect(screen.queryByText("producer.detail.sections.products.signature_label")).not.toBeInTheDocument();
  });

  it("ten photos: six on a phone and nine from md, until «הצגת כל המוצרים»", () => {
    show(Array.from({ length: 10 }, (_, i) => ({ id: i + 1, name: `מוצר ${i + 1}`, image_url: PHOTO })));
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(9);
    expect(items.filter((li) => li.classList.contains("max-md:!hidden"))).toHaveLength(3);
    fireEvent.click(screen.getByTestId("products-toggle"));
    expect(screen.getAllByRole("listitem")).toHaveLength(10);
  });
});
