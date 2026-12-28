import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import { R2_IMAGE_HOST } from "@/lib/cloudinary";

/**
 * MEH-4190 — the last places that showed a stored photo straight from
 * res.cloudinary.com (the full original, every view) now ask for the R2 copy:
 * the owner's round photo (Avatar), the kosher-stamp photo on a product sheet,
 * and the dashboard's praise screenshots. A URL that is not one of our stored
 * images (an OAuth avatar, the local placeholder) is shown as it was.
 */
vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));
vi.mock("next/image", () => ({ default: (props) => <img src={props.src} alt={props.alt} /> }));
vi.mock("@/components/Lightbox", () => ({ default: () => null }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), delete: vi.fn(), post: vi.fn() } }));

import Avatar from "@/components/ui/Avatar";
import ProductStampLine from "@/components/public/ProductStampLine";

const STORED = "https://res.cloudinary.com/dfzpscjks/image/upload/v1700000000/mehamakor/owner.jpg";
const srcs = (container) => [...container.querySelectorAll("img")].map((i) => i.getAttribute("src"));

describe("stored photos come from the R2 copy (MEH-4190)", () => {
  it("Avatar: twice the circle's width, from R2", () => {
    const { container } = render(<Avatar src={STORED} name="שירה" size={40} />);
    expect(srcs(container)).toEqual([`${R2_IMAGE_HOST}/o/w320/v1700000000/mehamakor/owner.jpg`]);
  });

  it("Avatar: a large circle gets the 640 copy", () => {
    const { container } = render(<Avatar src={STORED} name="שירה" size={200} />);
    expect(srcs(container)).toEqual([`${R2_IMAGE_HOST}/o/w640/v1700000000/mehamakor/owner.jpg`]);
  });

  it("Avatar: an OAuth photo is shown unchanged", () => {
    const google = "https://lh3.googleusercontent.com/a/abc=s96-c";
    const { container } = render(<Avatar src={google} name="שירה" size={40} />);
    expect(srcs(container)).toEqual([google]);
  });

  it("ProductStampLine: the sheet's stamp thumbnail", () => {
    const product = { packaging_stamp: { supervisor: "בד״ץ", stamp_url: STORED } };
    const { container } = render(<ProductStampLine product={product} variant="sheet" />);
    const all = srcs(container);
    expect(all).toEqual([`${R2_IMAGE_HOST}/o/w320/v1700000000/mehamakor/owner.jpg`]);
    expect(all.some((s) => new URL(s).hostname === "res.cloudinary.com")).toBe(false);
  });
});
