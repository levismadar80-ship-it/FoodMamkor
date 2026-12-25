import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";

// Load jumps (04/12, Sapir's screen recording): on a phone every swipe of the
// business-page hero showed an empty sand box for 1–2 s, because the carousel
// was ONE image whose src changed per slide — the next photo was only asked
// for after the swipe. Now the current slide and its neighbours are mounted,
// keyed by index, so the next photo is already fetched and a seen photo never
// reloads; and a small copy of the photo is painted behind the slot while the
// full one loads.
vi.mock("next-intl", () => ({
  useTranslations: () => (key, vars) => `${key}:${vars?.current ?? ""}`,
}));
vi.mock("@/i18n/navigation", () => ({ Link: ({ children }) => <a>{children}</a> }));
vi.mock("@/components/ShareButton", () => ({ default: () => null }));
vi.mock("@/components/FavoriteButton", () => ({ default: () => null }));
vi.mock("@/components/Lightbox", () => ({ default: () => null }));
vi.mock("@/components/ImageWithFallback", () => ({
  default: (props) => (
    <div
      data-testid="slide"
      data-src={props.src}
      data-loading={props.loading ?? ""}
      data-priority={String(Boolean(props.priority))}
      data-fetch-priority={props.fetchPriority ?? ""}
      aria-hidden={props["aria-hidden"]}
      className={props.className}
    />
  ),
}));

import ImageGallery, { carouselSlides } from "@/components/ImageGallery";

const OUR = (n) => `https://res.cloudinary.com/dfzpscjks/image/upload/v1/producers/p${n}.jpg`;
const carousel = () => screen.getByTestId("gallery-carousel");
const slides = () => within(carousel()).getAllByTestId("slide");
const visible = () => slides().filter((el) => !el.className.includes("opacity-0"));

function swipe(fromX, toX, { dy = 0, secondFinger = false } = {}) {
  const el = carousel();
  fireEvent.touchStart(el, { touches: [{ clientX: fromX, clientY: 0 }] });
  if (secondFinger) fireEvent.touchStart(el, { touches: [{ clientX: fromX, clientY: 0 }, { clientX: 0, clientY: 0 }] });
  fireEvent.touchMove(el, { touches: [{ clientX: toX, clientY: dy }] });
  fireEvent.touchEnd(el);
}

/** The next photo on a Hebrew page: the finger moves right (MEH-4467). */
const swipeNext = () => swipe(100, 300);

describe("carouselSlides — which slides stay mounted", () => {
  it("0 photos: none", () => expect(carouselSlides(0, 0)).toEqual([]));
  it("1 photo: just it", () => expect(carouselSlides(0, 1)).toEqual([0]));
  it("2 photos: both, once each", () => expect(carouselSlides(0, 2).sort()).toEqual([0, 1]));
  it("5 photos at the first: first, second, last (wraps)", () => expect(carouselSlides(0, 5)).toEqual([0, 1, 4]));
  it("5 photos in the middle: it, then its two neighbours", () => expect(carouselSlides(2, 5)).toEqual([2, 3, 1]));
});

describe("ImageGallery phone carousel preloads its neighbours", () => {
  it("many photos: current visible, neighbours mounted hidden (native lazy: fetched in a phone viewport, never in the desktop display:none)", () => {
    render(<ImageGallery images={[OUR(0), OUR(1), OUR(2), OUR(3)]} producerName="x" />);
    expect(slides().map((el) => el.dataset.src).sort()).toEqual([OUR(0), OUR(1), OUR(3)].sort());
    expect(visible()).toHaveLength(1);
    expect(visible()[0].dataset.src).toBe(OUR(0));
    expect(visible()[0].dataset.priority).toBe("true");
    // The first image in the carousel is the visible one (an E2E reads
    // locator("img").first() as the hero, producer-detail.spec.ts:811).
    expect(slides()[0]).toBe(visible()[0]);
    const hidden = slides().filter((el) => el.className.includes("opacity-0"));
    expect(hidden).toHaveLength(2);
    for (const el of hidden) {
      expect(el.getAttribute("aria-hidden")).toBe("true");
      expect(el.dataset.loading).toBe("");
      expect(el.dataset.priority).toBe("false");
    }
  });

  it("after a swipe the next photo is the SAME element (no reload), and the one after is fetched", () => {
    render(<ImageGallery images={[OUR(0), OUR(1), OUR(2), OUR(3)]} producerName="x" />);
    const nextBefore = slides().find((el) => el.dataset.src === OUR(1));
    swipeNext();
    expect(visible()).toHaveLength(1);
    expect(visible()[0]).toBe(nextBefore);
    expect(slides()[0]).toBe(nextBefore);
    expect(slides().map((el) => el.dataset.src)).toContain(OUR(2));
  });

  it.each([
    ["rtl", "right", 100, 300],
    ["ltr", "left", 300, 100],
  ])("%s: a finger moving %s shows the next photo, like the full-screen view", (dir, _way, from, to) => {
    document.documentElement.setAttribute("dir", dir);
    try {
      render(<ImageGallery images={[OUR(0), OUR(1), OUR(2), OUR(3)]} producerName="x" />);
      swipe(from, to);
      expect(visible()[0].dataset.src).toBe(OUR(1));
      swipe(to, from);
      expect(visible()[0].dataset.src).toBe(OUR(0));
    } finally {
      document.documentElement.removeAttribute("dir");
    }
  });

  it.each([
    ["a scroll that drifted sideways", { dy: 260 }],
    ["two fingers", { secondFinger: true }],
  ])("%s does not change the photo", (_what, gesture) => {
    render(<ImageGallery images={[OUR(0), OUR(1), OUR(2), OUR(3)]} producerName="x" />);
    swipe(100, 300, gesture);
    expect(visible()[0].dataset.src).toBe(OUR(0));
  });

  it("one finger on a zoomed-in page moves around the photo, it does not change it (MEH-4467)", () => {
    vi.stubGlobal("visualViewport", { ...window.visualViewport, scale: 2 });
    try {
      render(<ImageGallery images={[OUR(0), OUR(1), OUR(2), OUR(3)]} producerName="x" />);
      swipeNext();
      expect(visible()[0].dataset.src).toBe(OUR(0));
    } finally {
      vi.unstubAllGlobals();
    }
    swipeNext();
    expect(visible()[0].dataset.src).toBe(OUR(1));
  });

  it("one photo: one slide, visible", () => {
    render(<ImageGallery images={[OUR(0)]} producerName="x" />);
    expect(slides()).toHaveLength(1);
    expect(visible()).toHaveLength(1);
  });

  it("paints our small 320px copy behind the slot while the photo loads", () => {
    render(<ImageGallery images={[OUR(0), OUR(1)]} producerName="x" />);
    expect(carousel().style.backgroundImage).toBe(
      'url("https://img.mehamakor.co.il/o/w320/v1/producers/p0.jpg")',
    );
  });

  it("not one of our uploads: no background (it would be the full original)", () => {
    render(<ImageGallery images={["https://images.unsplash.com/photo-1"]} producerName="x" />);
    expect(carousel().style.backgroundImage).toBe("");
  });

  // MEH-4467: Next 16 preloads a `priority` photo but no longer asks for it
  // ahead of the scripts; only the first photo asks.
  it("only the first photo is fetched ahead of the rest", () => {
    render(<ImageGallery images={[OUR(0), OUR(1), OUR(2), OUR(3)]} producerName="x" />);
    expect(slides().filter((el) => el.dataset.fetchPriority === "high").map((el) => el.dataset.src)).toEqual([OUR(0)]);
  });
});
