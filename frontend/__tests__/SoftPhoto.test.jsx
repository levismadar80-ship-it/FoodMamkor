/**
 * 23/12/2026 (Sapir): product photos appear softly. A photo must never stay
 * hidden, so the cells are: still loading / already here / failed / reduced
 * motion / the photo a page is measured by / an opacity of its own.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { renderToString } from "react-dom/server";
import he from "../messages/he.json";

import ImageWithFallback from "@/components/ImageWithFallback";
import ProductThumb from "@/components/ui/ProductThumb";
import { softPhoto } from "@/lib/soft-photo";

const SRC = "https://res.cloudinary.com/demo/image/upload/v1/bread.jpg";
const animate = vi.fn();
let arrived = false;

beforeEach(() => {
  arrived = false;
  animate.mockClear();
  Element.prototype.animate = animate;
  vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockImplementation(() => arrived);
});
afterEach(() => {
  delete Element.prototype.animate;
  vi.restoreAllMocks();
});

const photo = (props) => {
  render(<ImageWithFallback src={SRC} alt="לחם" width={80} height={80} {...props} />);
  return screen.getByAltText("לחם");
};

describe("a photo that is still loading", () => {
  it("waits unseen, then fades in once", () => {
    const img = photo();
    expect(img.style.opacity).toBe("0");
    fireEvent.load(img);
    expect(img.style.opacity).toBe("");
    fireEvent.load(img);
    expect(animate).toHaveBeenCalledTimes(1);
  });

  it("the product photo in a list does the same", () => {
    render(<NextIntlClientProvider locale="he" messages={he}><ProductThumb src={SRC} name="לחם" px={80} className="w-20 h-20" /></NextIntlClientProvider>);
    const img = screen.getByRole("presentation");
    expect(img.style.opacity).toBe("0");
    fireEvent.load(img);
    expect(img.style.opacity).toBe("");
  });

  it("is not left hidden when it fails", () => {
    const img = document.createElement("img");
    softPhoto(img);
    expect(img.style.opacity).toBe("0");
    fireEvent.error(img);
    expect(img.style.opacity).toBe("");
  });
});

describe("a photo that must just show", () => {
  it("already here (the cache, Back)", () => {
    arrived = true;
    expect(photo().style.opacity).toBe("");
  });

  it.each([["priority", { priority: true }], ["eager", { loading: "eager" }], ["high priority", { fetchPriority: "high" }]])("the page's main photo: %s", (_name, props) => {
    expect(photo(props).style.opacity).toBe("");
  });

  it("reduced motion", () => {
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({ matches: query.includes("reduced-motion"), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    expect(photo().style.opacity).toBe("");
  });

  it("already partly drawn when the page wakes up", () => {
    vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(80);
    expect(photo().style.opacity).toBe("");
  });

  it("an opacity of its own stays", () => {
    expect(photo({ style: { opacity: 0.5 } }).style.opacity).toBe("0.5");
  });

  it("the server's HTML hides nothing", () => {
    expect(renderToString(<ImageWithFallback src={SRC} alt="לחם" width={80} height={80} />)).not.toContain("opacity");
  });
});
