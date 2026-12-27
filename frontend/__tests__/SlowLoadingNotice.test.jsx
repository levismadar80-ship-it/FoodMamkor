/**
 * MEH-4316 (Sapir 27/12/2026) — a loader in view for more than 6 seconds brings
 * «עדיין טוען» in a toast, and the toast leaves with the loader.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import BrandLoader from "@/components/BrandLoader";
import SlowLoadingNotice from "@/components/SlowLoadingNotice";
import Toaster from "@/components/Toaster";
import { SkeletonList, SkeletonProducerGrid } from "@/components/Skeleton";
import { SLOW_AFTER_MS } from "@/lib/slow-loading";

const TEXT = he.a11y.slow_loading;
let top = 0;
const page = (loaders) => (
  <NextIntlClientProvider locale="he" messages={he}>
    <Toaster />
    <SlowLoadingNotice />
    {loaders}
  </NextIntlClientProvider>
);
const wait = (ms) => act(() => vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers();
  top = 0;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(() => /** @type {any} */ ({ top, bottom: top + 100, height: 100 }));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("the slow-loading notice", () => {
  it.each([
    ["a skeleton list", <SkeletonList key="l" />],
    ["the businesses grid", <SkeletonProducerGrid key="g" />],
    ["the brand loader", <BrandLoader key="b" label="טוען…" />],
  ])("%s: nothing before 6 seconds, the notice after, gone with the loader", (_name, loader) => {
    const { rerender } = render(page(loader));
    wait(SLOW_AFTER_MS - 1);
    expect(screen.queryByText(TEXT)).toBeNull();
    wait(1);
    expect(screen.getByText(TEXT)).toBeInTheDocument();
    rerender(page(null));
    expect(screen.queryByText(TEXT)).toBeNull();
  });

  it("two slow loaders: one notice, until the last one leaves", () => {
    const { rerender } = render(page([<SkeletonList key="a" />, <SkeletonList key="b" />]));
    wait(SLOW_AFTER_MS);
    expect(screen.getAllByText(TEXT)).toHaveLength(1);
    rerender(page([<SkeletonList key="a" />]));
    expect(screen.getByText(TEXT)).toBeInTheDocument();
    rerender(page(null));
    expect(screen.queryByText(TEXT)).toBeNull();
  });

  it("a list that waits below the fold says nothing until it is scrolled to", () => {
    top = window.innerHeight + 1;
    render(page(<SkeletonList />));
    wait(SLOW_AFTER_MS * 3);
    expect(screen.queryByText(TEXT)).toBeNull();
    top = 0;
    wait(1000);
    expect(screen.getByText(TEXT)).toBeInTheDocument();
  });

  it("a quick load never says it", () => {
    const { rerender } = render(page(<SkeletonList />));
    wait(3000);
    rerender(page(null));
    wait(SLOW_AFTER_MS * 2);
    expect(screen.queryByText(TEXT)).toBeNull();
  });
});
