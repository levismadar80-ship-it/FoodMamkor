import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, fireEvent, act, screen } from "@testing-library/react";
import { useCardPrefetch, HOVER_MS, REST_MS } from "@/lib/use-card-prefetch";

// Which business pages are fetched before a tap, and which are not. That a
// fetched page then opens without the server: e2e/flows/84-card-opens-ready-page.

const prefetch = vi.fn();
const router = { prefetch };
const full = () => prefetch.mock.calls.filter(([, o]) => o?.kind === "full").map(([href]) => href);

function Card({ href, top = 0, selects = false }) {
  const { cardRef, intent } = useCardPrefetch(router, href, !selects);
  return (
    <article
      ref={(el) => {
        cardRef.current = el;
        if (el) el.getBoundingClientRect = () => ({ top, bottom: top + 300, left: 0, right: 300, width: 300, height: 300 });
      }}
      data-testid={href}
      {...intent}
    />
  );
}

const scrollAndRest = () => {
  fireEvent.scroll(document);
  act(() => vi.advanceTimersByTime(REST_MS));
};
const screenOf = (touch) => vi.stubGlobal("matchMedia", (q) => ({ matches: touch && q === "(hover: none)" }));

beforeEach(() => {
  vi.useFakeTimers();
  prefetch.mockClear();
  window.history.replaceState(null, "", `/list-${Math.random()}`); // a fresh page budget
  vi.stubGlobal("innerHeight", 800);
  vi.stubGlobal("innerWidth", 400);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete navigator.connection;
});

describe("touch screen: the cards on screen once the list rests", () => {
  beforeEach(() => screenOf(true));

  it("nothing before the visitor scrolls", () => {
    render(<Card href="/a" top={200} />);
    act(() => vi.advanceTimersByTime(60_000));
    expect(prefetch).not.toHaveBeenCalled();
  });

  it("the nearest to the middle, not the ones out of sight", () => {
    render(<><Card href="/above" top={-900} /><Card href="/edge" top={-250} /><Card href="/mid" top={260} /><Card href="/low" top={580} /><Card href="/below" top={1200} /></>);
    scrollAndRest();
    expect(full()).toEqual(["/mid", "/low"]);
  });

  it("not while the list still moves", () => {
    render(<Card href="/a" top={200} />);
    for (let i = 0; i < 5; i++) { fireEvent.scroll(document); act(() => vi.advanceTimersByTime(REST_MS - 50)); }
    expect(full()).toEqual([]);
    act(() => vi.advanceTimersByTime(50));
    expect(full()).toEqual(["/a"]);
  });

  it("each card once, and no more than six on a page", () => {
    for (let i = 0; i < 9; i++) {
      const { unmount } = render(<Card href={`/c${i}`} top={200} />);
      scrollAndRest();
      scrollAndRest();
      unmount();
    }
    expect(full()).toEqual(Array.from({ length: 6 }, (_, i) => `/c${i}`));
  });

  it("not on data saver or a slow connection", () => {
    render(<Card href="/a" top={200} />);
    for (const connection of [{ saveData: true }, { effectiveType: "slow-2g" }, { effectiveType: "3g" }]) {
      Object.defineProperty(navigator, "connection", { value: connection, configurable: true });
      scrollAndRest();
    }
    expect(full()).toEqual([]);
    Object.defineProperty(navigator, "connection", { value: { effectiveType: "4g" }, configurable: true });
    scrollAndRest();
    expect(full()).toEqual(["/a"]);
  });

  it("not for a card whose tap selects it (the map)", () => {
    render(<Card href="/a" top={200} selects />);
    scrollAndRest();
    expect(prefetch).not.toHaveBeenCalled();
  });

  it("a finger on the card fetches the light part only", () => {
    render(<Card href="/a" top={200} />);
    fireEvent.touchStart(screen.getByTestId("/a"));
    fireEvent.pointerEnter(screen.getByTestId("/a"), { pointerType: "touch" });
    act(() => vi.advanceTimersByTime(1000));
    expect(prefetch).toHaveBeenCalledWith("/a");
    expect(full()).toEqual([]);
  });
});

describe("mouse", () => {
  beforeEach(() => screenOf(false));

  it("a pointer that rests on the card fetches the page; one that passes does not", () => {
    render(<><Card href="/a" /><Card href="/b" /></>);
    fireEvent.pointerEnter(screen.getByTestId("/a"), { pointerType: "mouse" });
    act(() => vi.advanceTimersByTime(HOVER_MS - 1));
    fireEvent.pointerLeave(screen.getByTestId("/a"));
    fireEvent.pointerEnter(screen.getByTestId("/b"), { pointerType: "mouse" });
    act(() => vi.advanceTimersByTime(HOVER_MS));
    expect(full()).toEqual(["/b"]);
  });

  it("scrolling fetches nothing", () => {
    render(<Card href="/a" top={200} />);
    scrollAndRest();
    expect(prefetch).not.toHaveBeenCalled();
  });
});
