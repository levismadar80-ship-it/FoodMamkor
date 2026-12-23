import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, fireEvent, act, screen } from "@testing-library/react";
import { useCardPrefetch, HOVER_MS, REST_MS } from "@/lib/use-card-prefetch";

// Which business pages are fetched before a tap, and which are not. That a
// fetched page then opens without the server: e2e/flows/84-card-opens-ready-page.

const prefetch = vi.fn();
const router = { prefetch };
const full = () => prefetch.mock.calls.filter(([, o]) => o?.kind === "full").map(([href]) => href);

function Card({ href, top = 0 }) {
  const { card, intent } = useCardPrefetch(router, href);
  return (
    <article {...card} data-testid={href} data-top={top}>
      <button type="button" data-testid={`link ${href}`} {...intent}>name</button>
    </article>
  );
}

const swipe = (scroller = document) => {
  fireEvent.touchMove(document.body);
  fireEvent.scroll(scroller);
};
const scrollAndRest = (scroller) => {
  swipe(scroller);
  act(() => vi.advanceTimersByTime(REST_MS));
};
const screenOf = (touch) => vi.stubGlobal("matchMedia", (q) => ({ matches: touch && q === "(hover: none)" }));

beforeEach(() => {
  vi.useFakeTimers();
  prefetch.mockClear();
  window.history.replaceState(null, "", `/list-${Math.random()}`); // a fresh page budget
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function box() {
    const top = Number(this.dataset.top);
    return { top, bottom: top + 300, left: 0, right: 300, width: 300, height: 300 };
  });
  vi.stubGlobal("innerHeight", 800);
  vi.stubGlobal("innerWidth", 400);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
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
    for (let i = 0; i < 5; i++) { swipe(); act(() => vi.advanceTimersByTime(REST_MS - 50)); }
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

  it("not after a scroll no finger made (Back, a jump to an anchor)", () => {
    render(<Card href="/a" top={200} />);
    fireEvent.scroll(document);
    act(() => vi.advanceTimersByTime(REST_MS));
    expect(prefetch).not.toHaveBeenCalled();
    // The swipe before a Back is spent once the list rested.
    scrollAndRest();
    prefetch.mockClear();
    render(<Card href="/b" top={200} />);
    fireEvent.scroll(document);
    act(() => vi.advanceTimersByTime(REST_MS));
    expect(prefetch).not.toHaveBeenCalled();
  });

  it("not when a sheet over the list is what scrolls", () => {
    render(<><Card href="/a" top={200} /><div data-testid="sheet" /></>);
    scrollAndRest(screen.getByTestId("sheet"));
    expect(prefetch).not.toHaveBeenCalled();
  });

  it("a new search on the same card is a new page", () => {
    const { rerender } = render(<Card href="/a?st=1" top={200} />);
    scrollAndRest();
    rerender(<Card href="/a?st=2" top={200} />);
    scrollAndRest();
    expect(full()).toEqual(["/a?st=1", "/a?st=2"]);
  });

  it("a finger on the card fetches the light part only", () => {
    render(<Card href="/a" top={200} />);
    fireEvent.touchStart(screen.getByTestId("link /a"));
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
