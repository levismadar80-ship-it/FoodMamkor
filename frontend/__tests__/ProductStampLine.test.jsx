import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import he from "../messages/he.json";

/**
 * MEH-4254 — «כשרות: X» on a packed product (option ב: the row and
 * the sheet). Cells: no stamp / approved stamp × row / sheet; the sheet's photo
 * opens full size; nothing ever says «כשר». Keys resolve from the real he.json,
 * so a renamed key renders the raw key and fails.
 */
const lookup = (full) => full.split(".").reduce((o, k) => (o == null ? undefined : o[k]), he);

vi.mock("next-intl", () => ({
  useTranslations: (ns) => (key, vals) => {
    const full = ns ? `${ns}.${key}` : key;
    const v = lookup(full);
    if (typeof v !== "string") return full;
    return v.replace(/\{(\w+)\}/g, (m, k) => (vals && k in vals ? String(vals[k]) : m));
  },
}));
vi.mock("next/image", () => ({ default: (props) => <img src={props.src} alt={props.alt} /> }));
vi.mock("@/components/Lightbox", () => ({
  default: ({ images }) => <div data-testid="lightbox">{images.join(",")}</div>,
}));

import ProductStampLine from "@/components/public/ProductStampLine";

const BODY = "בד״ץ קהילת חב״ד ליובאוויטש בת חפר";
const STAMP = "https://res.cloudinary.com/demo/image/upload/v1/stamp.jpg";
const stamped = { packaging_stamp: { supervisor: BODY, stamp_url: STAMP } };

describe("ProductStampLine", () => {
  it.each(["row", "sheet"])("renders nothing without an approved stamp (%s)", (variant) => {
    for (const product of [{}, { packaging_stamp: null }, { packaging_stamp: { supervisor: BODY, stamp_url: "" } }]) {
      const { container, unmount } = render(<ProductStampLine product={product} variant={variant} />);
      expect(container.innerHTML).toBe("");
      unmount();
    }
  });

  it("row: one grey line quoting the package", () => {
    render(<ProductStampLine product={stamped} variant="row" />);
    expect(screen.getByTestId("product-row-stamp").textContent).toBe(`כשרות: ${BODY}`);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("sheet: the line, its source and the stamp photo that opens full size", async () => {
    render(<ProductStampLine product={stamped} variant="sheet" />);
    const block = screen.getByTestId("product-sheet-stamp");
    expect(block.textContent).toContain(`כשרות: ${BODY}`);
    expect(block.textContent).toContain("לפי צילום מבית העסק. הפרטים המדויקים מופיעים על האריזה");
    expect(screen.queryByTestId("lightbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "צילום החותמת על האריזה" }));
    expect((await screen.findByTestId("lightbox")).textContent).toBe(STAMP);
  });

  it.each(["row", "sheet"])("never says «כשר» (%s)", (variant) => {
    const { container } = render(<ProductStampLine product={stamped} variant={variant} />);
    expect(container.textContent).not.toMatch(/כשר(?!ות: )/); // «כשרות: X» names the body; «כשר» is a claim
  });
});
