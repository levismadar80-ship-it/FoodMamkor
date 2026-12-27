/**
 * MEH-4316 (Sapir 27/12/2026) — a loader in view for more than 6 seconds brings
 * «עדיין טוען» in a toast, a pressed button brings its own words, and the toast
 * leaves with what waited.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import BrandLoader from "@/components/BrandLoader";
import SlowLoadingNotice from "@/components/SlowLoadingNotice";
import Toaster from "@/components/Toaster";
import { SkeletonBlock, SkeletonList, SkeletonProducerGrid } from "@/components/Skeleton";
import Button from "@/components/ui/Button";
import Pressable from "@/components/ui/Pressable";
import { SLOW_AFTER_MS } from "@/lib/slow-loading";

const TEXT = he.a11y.slow_loading;
const ACTION = he.a11y.slow_action;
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
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function box() {
    const height = /** @type {any} */ (this).hidden ? 0 : 100; // as in a browser
    return /** @type {any} */ ({ top, bottom: top + height, height });
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("the slow-loading notice", () => {
  it.each([
    ["a skeleton list", <SkeletonList key="l" />],
    ["the businesses grid", <SkeletonProducerGrid key="g" />],
    ["a hand-made loader", <SkeletonBlock key="s" watch />],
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

  it("a list that waits below the fold says nothing, and counts from when it is seen", () => {
    top = window.innerHeight + 1;
    render(page(<SkeletonList />));
    wait(SLOW_AFTER_MS * 3);
    expect(screen.queryByText(TEXT)).toBeNull();
    top = 0;
    wait(SLOW_AFTER_MS - 1000);
    expect(screen.queryByText(TEXT)).toBeNull();
    wait(1000);
    expect(screen.getByText(TEXT)).toBeInTheDocument();
  });

  it("a plain block says nothing", () => {
    render(page(<SkeletonBlock />));
    wait(SLOW_AFTER_MS * 2);
    expect(screen.queryByText(TEXT)).toBeNull();
  });

  it.each([
    ["Button", (loading) => <Button loading={loading}>שליחה</Button>],
    ["Pressable", (loading) => <Pressable loading={loading}>שליחה</Pressable>],
  ])("a %s that works for 6 seconds: its own words, gone when it ends", (_name, button) => {
    const { rerender } = render(page(button(true)));
    wait(SLOW_AFTER_MS);
    expect(screen.getByText(ACTION)).toBeInTheDocument();
    expect(screen.queryByText(TEXT)).toBeNull();
    rerender(page(button(false)));
    expect(screen.queryByText(ACTION)).toBeNull();
  });

  it("a button that already says what it does adds nothing", () => {
    render(page(<Button loading loadingText="קוראים את התפריט…">קריאה</Button>));
    wait(SLOW_AFTER_MS * 2);
    expect(screen.queryByText(ACTION)).toBeNull();
  });

  it("a page and a button both slow: the button's words", () => {
    render(page([<SkeletonList key="l" />, <Button key="b" loading>שליחה</Button>]));
    wait(SLOW_AFTER_MS);
    expect(screen.getByText(ACTION)).toBeInTheDocument();
    expect(screen.queryByText(TEXT)).toBeNull();
  });

  it("a quick load never says it", () => {
    const { rerender } = render(page(<SkeletonList />));
    wait(3000);
    rerender(page(null));
    wait(SLOW_AFTER_MS * 2);
    expect(screen.queryByText(TEXT)).toBeNull();
  });
});
