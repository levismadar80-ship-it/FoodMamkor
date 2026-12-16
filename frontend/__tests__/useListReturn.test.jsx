// MEH-3810: lib/use-list-return.js — Back from a card brings back the loaded
// pages of an infinite-scroll list (the /producers bug: page 2 was lost and the
// reader landed ~750 px from the card she opened).
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import { useState } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

let historyReturn = false;
vi.mock("@/lib/route-memory", async (importOriginal) => ({ ...(await importOriginal()), consumeHistoryReturn: () => historyReturn }));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
import { trackEvent } from "@/lib/analytics";

import { useListReturn, MAX_RESTORED_ITEMS } from "@/lib/use-list-return";
import Pressable from "@/components/ui/Pressable";

const KEY = "list-return:test";
// The hook's stash, read the way the hook writes it.
const stashRaw = () => window.sessionStorage.getItem(KEY);
const stash = () => JSON.parse(stashRaw());

function List({ enabled = true, items = [{ id: "p25" }], restore = () => {}, rememberFirstPage = false }) {
  useListReturn({ key: "test", enabled, rememberFirstPage, pages: { items, nextPage: 3, hasMore: true, total: 60 }, restore });
  return (
    <article data-testid="producer-card">
      {/* eslint-disable-next-line design-system/no-html-anchor -- a test double of the card's router Link: the hook stashes on a link click */}
      <a href="/producer/p25">card</a><span>card body</span><Pressable>save</Pressable>
    </article>
  );
}

beforeEach(() => {
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/producers");
  historyReturn = false;
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => { cb(0); return 0; });
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function leaveByCard(props) {
  const { unmount } = render(<List {...props} />);
  screen.getByText("card").addEventListener("click", (e) => e.preventDefault()); // jsdom: no navigation
  fireEvent.click(screen.getByText("card"));
  unmount();
}

describe("useListReturn (MEH-3810)", () => {
  it("a link click saves the loaded pages; a history return restores them", () => {
    leaveByCard({});
    expect(stash().pages.items).toEqual([{ id: "p25" }]);
    historyReturn = true;
    const restore = vi.fn();
    render(<List items={[]} restore={restore} />);
    expect(restore).toHaveBeenCalledWith({ items: [{ id: "p25" }], nextPage: 3, hasMore: true, total: 60 });
  });

  it("a stash older than 30 minutes is another visit: nothing is restored", () => {
    leaveByCard({});
    const entry = stash();
    window.sessionStorage.setItem(KEY, JSON.stringify({ ...entry, at: Date.now() - 31 * 60 * 1000 }));
    historyReturn = true;
    const restore = vi.fn();
    render(<List items={[]} restore={restore} />);
    expect(restore).not.toHaveBeenCalled();
  });

  it("Back/Forward away from the list (popstate) also saves it", () => {
    render(<List />);
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(stash().pages.items).toEqual([{ id: "p25" }]);
  });

  it("a first-page filtered list retains its scroll snapshot and exact query", () => {
    window.history.replaceState(null, "", "/producers?has_delivery=1&sort=name");
    leaveByCard({ items: [], rememberFirstPage: true });
    expect(stash().href).toBe("/producers?has_delivery=1&sort=name");
    historyReturn = true;
    const restore = vi.fn();
    render(<List items={[]} rememberFirstPage restore={restore} />);
    expect(restore).toHaveBeenCalledWith({ items: [], nextPage: 3, hasMore: true, total: 60 });
  });

  it("leaving by popstate stores the prior listing URL, not the destination", () => {
    window.history.replaceState(null, "", "/producers?has_delivery=1");
    render(<List />);
    window.history.replaceState(null, "", "/business");
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(stash().href).toBe("/producers?has_delivery=1");
  });

  it("remembers a bare card tap but not its save button", () => {
    render(<List />);
    fireEvent.click(screen.getByText("save"));
    expect(stashRaw()).toBeNull();
    fireEvent.click(screen.getByText("card body"));
    expect(stash().pages.items).toEqual([{ id: "p25" }]);
  });

  it("a fresh arrival (a link, not Back) starts the list over", () => {
    leaveByCard({});
    const restore = vi.fn();
    render(<List items={[]} restore={restore} />);
    expect(restore).not.toHaveBeenCalled();
  });

  it("another query is another list: nothing is restored", () => {
    leaveByCard({});
    window.history.replaceState(null, "", "/producers?category=3");
    historyReturn = true;
    const restore = vi.fn();
    render(<List items={[]} restore={restore} />);
    expect(restore).not.toHaveBeenCalled();
  });

  it("with a filter or sort on (enabled=false), the stash is cleared", () => {
    leaveByCard({});
    leaveByCard({ enabled: false });
    expect(stashRaw()).toBeNull();
  });

  it("no loaded pages, or more than the cap, saves nothing", () => {
    leaveByCard({ items: [] });
    expect(stashRaw()).toBeNull();
    leaveByCard({ items: Array.from({ length: MAX_RESTORED_ITEMS + 1 }, (_, i) => ({ id: i })) });
    expect(stashRaw()).toBeNull();
  });

  it("MEH-4167: a scroll from code is counted with the list and the distance; a correct native restore sends nothing", async () => {
    vi.mocked(trackEvent).mockClear();
    Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
    const stash = { search: "", y: 900, at: Date.now(), pages: { items: [{ id: "p25" }], nextPage: 3, hasMore: true, total: 60 } };
    window.sessionStorage.setItem(KEY, JSON.stringify(stash));
    historyReturn = true;
    render(<List items={[]} />);
    // Nothing rendered made 900 reachable: the frame-by-frame wait takes over.
    await act(() => new Promise((r) => setTimeout(r, 0)));
    expect(window.scrollTo).toHaveBeenCalledWith(0, 900);
    expect(trackEvent).toHaveBeenCalledWith("list_restore_scroll", { list: "test", delta_px: 900 });

    cleanup();
    vi.mocked(trackEvent).mockClear();
    Object.defineProperty(window, "scrollY", { value: 899, configurable: true });
    window.sessionStorage.setItem(KEY, JSON.stringify(stash));
    historyReturn = true;
    render(<List items={[]} />);
    await act(() => new Promise((r) => setTimeout(r, 0)));
    expect(trackEvent).not.toHaveBeenCalled();
  });

  // MEH-4605: on an iPhone the list painted once at the browser's own restore,
  // then jumped a frame later. The scroll now lands in the commit that renders
  // the restored rows, before paint, with no animation frame in between.
  it("MEH-4605: the restored rows and the scroll reach the screen in the same frame", () => {
    vi.mocked(window.requestAnimationFrame).mockImplementation(() => 0); // no frame ever runs
    Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
    const stash = { search: "", y: 900, at: Date.now(), pages: { items: [{ id: "p1" }, { id: "p25" }], nextPage: 3, hasMore: true, total: 60 } };
    window.sessionStorage.setItem(KEY, JSON.stringify(stash));
    historyReturn = true;
    function Restoring() {
      const [items, setItems] = useState([]);
      // The page is tall enough only once the restored rows are rendered.
      Object.defineProperty(document.documentElement, "scrollHeight", { value: items.length ? 3000 : 800, configurable: true });
      useListReturn({ key: "test", enabled: true, pages: { items, nextPage: 2, hasMore: true, total: 60 }, restore: (p) => setItems(p.items) });
      return <ul>{items.map((i) => <li key={i.id}>{i.id}</li>)}</ul>;
    }
    render(<Restoring />);
    expect(screen.getByText("p25")).toBeTruthy();
    expect(window.scrollTo).toHaveBeenCalledWith(0, 900);
  });
});
