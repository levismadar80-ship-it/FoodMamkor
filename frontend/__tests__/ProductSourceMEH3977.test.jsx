import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import he from "../messages/he.json";

/**
 * MEH-3977 — «מבית …»: a shop's product made by another business on the
 * site. The sheet links to that business; the admin picks it per product.
 * Keys resolve from the real he.json, so a missing key renders raw and fails.
 * Cells — sheet: (no source / source). Picker: (no source → search 0 hits /
 * many hits → pick) and (source → remove).
 */
const lookup = (full) => full.split(".").reduce((o, k) => (o == null ? undefined : o[k]), he);

vi.mock("next-intl", () => ({
  useLocale: () => "he",
  useTranslations: (ns) => (key, vals) => {
    const full = ns ? `${ns}.${key}` : key;
    const v = lookup(full);
    if (typeof v !== "string") return full;
    return v.replace(/\{(\w+)\}/g, (m, k) => (vals && k in vals ? String(vals[k]) : m));
  },
}));

vi.mock("next/image", () => ({
  default: (props) => <img data-testid="sheet-image" src={props.src} alt={props.alt} />,
}));

vi.mock("@phosphor-icons/react", async (importOriginal) => ({
  ...(await importOriginal()),
  ShareNetwork: () => null, // MEH-3622: ProductSheet's share button
  Check: () => null, // MEH-3622: ProductSheet's share button
  WhatsappLogo: () => <span />,
  X: () => <span />,
  Phone: () => <span />,
  Globe: () => <span />,
  EnvelopeSimple: () => <span />,
  InstagramLogo: () => <span />,
  FacebookLogo: () => <span />,
  Receipt: () => <span />,
  CalendarCheck: () => <span />,
  CaretLeft: () => <span />,
  CaretRight: () => <span />,
  CaretDown: () => <span />,
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
  useRouter: () => ({ push: vi.fn() }),
}));

const apiGet = vi.fn();
const apiPut = vi.fn();
vi.mock("@/lib/api", () => ({ default: { get: (...a) => apiGet(...a), put: (...a) => apiPut(...a) } }));

// «אולי מבית» suggestions: one shared read per page (MEH-3977).
let suggestions;
vi.mock("@/lib/use-api", () => ({ useUserApi: () => ({ data: suggestions }) }));

vi.mock("@/lib/contact-tracking", () => ({
  pingWhatsAppBeacon: vi.fn(),
  markWhatsAppClickedLocal: vi.fn(),
}));

import ProductSheet from "@/components/public/ProductSheet";

const producer = { id: 7, name: "מאפיית השדה", phone: "0501234567" };
const renderSheet = (extra) =>
  render(<ProductSheet product={{ id: 11, name: "לחם כוסמין", ...extra }} producer={producer} onClose={vi.fn()} />);

import AdminProductSourcePicker from "@/components/admin/AdminProductSourcePicker";

const SHOP = "00000000-0000-4000-8000-000000000001";
const PRODUCT = "00000000-0000-4000-8000-000000000002";
const SOURCE_ID = "00000000-0000-4000-8000-000000000003";
const SOURCE = { name: "משק בורוכוב – אילן הלולן", slug: "ilanhalulan" };

describe("ProductSheet — «מבית» (MEH-3977)", () => {
  it("no source: no line", () => {
    renderSheet({});
    expect(screen.queryByTestId("product-sheet-made-by")).toBeNull();
  });

  it("a source: «מבית» and a link to that business page", () => {
    renderSheet({ source_producer: SOURCE });
    const line = screen.getByTestId("product-sheet-made-by");
    expect(line).toHaveTextContent("מבית משק בורוכוב – אילן הלולן");
    expect(screen.getByRole("link", { name: SOURCE.name })).toHaveAttribute("href", "/ilanhalulan");
  });
});

const hit = (id, name, city) => ({ id, name, slug: null, city, avg_rating: 0, reviews_count: 0, image: null });
const product = (source) => ({
  id: PRODUCT, name: "ביצים", price_unit: "unit", variants: [], source_producer: source,
});

describe("AdminProductSourcePicker (MEH-3977)", () => {
  beforeEach(() => {
    suggestions = [];
  });

  it("search with 0 hits says so; the business itself is never offered", async () => {
    apiGet.mockResolvedValueOnce({ data: { producers: [hit(SHOP, "פרי טבע", null)], products: [], cities: [], categories: [] } });
    render(<AdminProductSourcePicker producerId={SHOP} productId={PRODUCT} />);
    fireEvent.change(screen.getByTestId("admin-product-source-input"), { target: { value: "פרי" } });
    expect(await screen.findByTestId("admin-product-source-empty")).toHaveTextContent("לא נמצא בית עסק באתר בשם הזה");
  });

  it("many hits → picking one saves it and shows its name with «הסרת הקישור»", async () => {
    apiGet.mockResolvedValueOnce({
      data: { producers: [hit(SOURCE_ID, SOURCE.name, "בורוכוב"), hit("00000000-0000-4000-8000-000000000009", "משק אחר", null)], products: [], cities: [], categories: [] },
    });
    apiPut.mockResolvedValueOnce({ data: product(SOURCE) });
    render(<AdminProductSourcePicker producerId={SHOP} productId={PRODUCT} />);
    fireEvent.change(screen.getByTestId("admin-product-source-input"), { target: { value: "משק" } });
    fireEvent.click(await screen.findByRole("button", { name: `${SOURCE.name} · בורוכוב` }));
    await waitFor(() => expect(screen.getByTestId("admin-product-source-name")).toHaveTextContent(SOURCE.name));
    expect(apiPut).toHaveBeenLastCalledWith(
      `/admin/producers/${SHOP}/products/${PRODUCT}/source`,
      { source_producer_id: SOURCE_ID },
    );
  });

  it("a source → «הסרת הקישור» clears it and the search comes back", async () => {
    apiPut.mockResolvedValueOnce({ data: product(null) });
    render(<AdminProductSourcePicker producerId={SHOP} productId={PRODUCT} initialSource={SOURCE} />);
    fireEvent.click(screen.getByRole("button", { name: "הסרת הקישור" }));
    expect(await screen.findByTestId("admin-product-source-input")).toBeInTheDocument();
    expect(apiPut).toHaveBeenLastCalledWith(
      `/admin/producers/${SHOP}/products/${PRODUCT}/source`,
      { source_producer_id: null },
    );
  });

  const suggestion = (productId) => ({
    product_id: productId, source_id: SOURCE_ID, source_name: SOURCE.name, source_slug: SOURCE.slug, reasons: ["name"],
  });

  it("0 suggestions for this product → no «אולי מבית» row", () => {
    suggestions = [suggestion("00000000-0000-4000-8000-000000000099")];
    render(<AdminProductSourcePicker producerId={SHOP} productId={PRODUCT} />);
    expect(screen.queryByTestId("admin-product-source-suggested")).toBeNull();
  });

  it("a malformed suggestions read shows none", () => {
    suggestions = [{ product_id: PRODUCT }];
    render(<AdminProductSourcePicker producerId={SHOP} productId={PRODUCT} />);
    expect(screen.queryByTestId("admin-product-source-suggested")).toBeNull();
  });

  it("a suggestion → one tap links it", async () => {
    suggestions = [suggestion(PRODUCT)];
    apiPut.mockResolvedValueOnce({ data: product(SOURCE) });
    render(<AdminProductSourcePicker producerId={SHOP} productId={PRODUCT} />);
    expect(screen.getByTestId("admin-product-source-suggested")).toHaveTextContent("אולי מבית:");
    fireEvent.click(screen.getByRole("button", { name: SOURCE.name }));
    await waitFor(() => expect(screen.getByTestId("admin-product-source-name")).toHaveTextContent(SOURCE.name));
    expect(apiPut).toHaveBeenLastCalledWith(
      `/admin/producers/${SHOP}/products/${PRODUCT}/source`,
      { source_producer_id: SOURCE_ID },
    );
    expect(screen.queryByTestId("admin-product-source-suggested")).toBeNull();
  });
});
