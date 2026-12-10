import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { HomeHero, HERO_END_ID } from "@/app/[locale]/home/HomeHero";

// Flaky spec 64 (10/12/2026): Chrome painted a half-parsed hero, and the
// bottom-anchored headline jumped up once the pill and the chips were parsed.
// HomeHero now holds the first paint with <link rel="expect" blocking="render">
// until the band's last child is parsed. These tests render the hero and read
// what React put in the document: the link (hoisted to <head>) and its target,
// which must exist and come after everything else in the band, or the frame
// the browser paints can still be missing the pill or the chips.

vi.mock("@/components/EnSearchNotice", () => ({ default: () => null }));
vi.mock("@/components/HeroSearch", () => ({ default: () => <input aria-label="search" /> }));
vi.mock("next-intl", () => ({ useTranslations: () => String }));
// FadeInSection watches the viewport through framer-motion's useInView; jsdom
// has no IntersectionObserver. The pose is not what these tests read.
vi.mock("framer-motion", () => ({ useInView: () => true }));

afterEach(() => {
  cleanup();
  for (const link of document.head.querySelectorAll('link[rel="expect"]')) link.remove();
});

const renderHero = () =>
  render(<HomeHero geoLoading={false} onNearMe={() => {}} onDeliveryCta={() => {}} userCity={null} />);

describe("HomeHero holds the first paint until the whole hero is parsed", () => {
  it("puts a render-blocking expect link in <head> that names the hero's end marker", () => {
    renderHero();
    const links = document.head.querySelectorAll('link[rel="expect"]');
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute("href")).toBe(`#${HERO_END_ID}`);
    expect(links[0].getAttribute("blocking")).toBe("render");
  });

  it("the marker is the last element of the band, after the search pill and the chips row", () => {
    renderHero();
    const marker = document.querySelector(`#${HERO_END_ID}`);
    expect(marker, "the expect link's target must be in the hero").not.toBeNull();
    const band = marker.parentElement;
    expect(band.lastElementChild).toBe(marker);
    const chips = screen.getByTestId("hero-chips-row");
    const pill = screen.getByRole("search");
    expect(chips.compareDocumentPosition(marker) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(pill.compareDocumentPosition(marker) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(marker.hidden).toBe(true);
  });
});
