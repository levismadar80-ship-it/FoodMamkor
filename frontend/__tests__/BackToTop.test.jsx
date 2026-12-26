import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Activity } from "react";
import { render, screen, act, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import RealBackToTop from "@/components/BackToTop";

// MEH-1687 phase 7: the aria-label comes from messages, so render inside the provider.
const BackToTop = () => (
  <NextIntlClientProvider locale="he" messages={he}>
    <RealBackToTop />
  </NextIntlClientProvider>
);

// Phosphor ArrowUp → identifiable span.
vi.mock("@phosphor-icons/react", () => ({
  ArrowUp: (props) => <span data-testid="icon-arrow-up" {...props} />,
}));

const LABEL = "חזרה לראש העמוד";

function setViewport(innerHeight, scrollY) {
  window.innerHeight = innerHeight;
  window.scrollY = scrollY;
}

beforeEach(() => {
  // matchMedia: desktop=false, reduced-motion=false by default.
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches: false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  window.scrollTo = vi.fn();
  // Flush the rAF throttle synchronously so scroll → state update is testable.
  window.requestAnimationFrame = (cb) => {
    cb();
    return 0;
  };
  setViewport(667, 0);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("BackToTop", () => {
  it("is hidden on load (scrollY = 0)", () => {
    render(<BackToTop />);
    expect(screen.queryByLabelText(LABEL)).not.toBeInTheDocument();
  });

  // MEH-3983: the button is mounted per page and kept in an <Activity> while
  // hidden. On Back to a list restored
  // mid-page it must be in the DOM when the scroll's animation frame returns,
  // not a React render later. Run outside act(), as the browser runs it.
  it("is in the DOM when the scroll's animation frame returns (MEH-3983)", () => {
    const frames = [];
    window.requestAnimationFrame = (cb) => frames.push(cb);
    render(<BackToTop />);
    const actEnv = globalThis.IS_REACT_ACT_ENVIRONMENT;
    globalThis.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      setViewport(667, 2119);
      window.dispatchEvent(new Event("scroll"));
      expect(frames, "the scroll asked for one animation frame").toHaveLength(1);
      frames[0](performance.now());
      expect(screen.queryByLabelText(LABEL)).toBeInTheDocument();
    } finally {
      globalThis.IS_REACT_ACT_ENVIRONMENT = actEnv;
    }
  });

  // MEH-3983: shown at depth, hidden (another page), shown again at the top.
  // The kept state says visible; the effect's re-run must read the scroll anew.
  it("is gone when its page is shown again at the top (Activity re-show)", async () => {
    const Page = ({ mode }) => (
      <Activity mode={mode}>
        <BackToTop />
      </Activity>
    );
    setViewport(667, 2119);
    const { rerender } = render(<Page mode="visible" />);
    expect(screen.queryByLabelText(LABEL), "visible at depth").toBeInTheDocument();
    await act(async () => rerender(<Page mode="hidden" />));
    setViewport(667, 0);
    // The re-shown subtree's effects can run at a lower priority than the
    // commit that shows it: wait for them rather than read the same tick.
    await act(async () => rerender(<Page mode="visible" />));
    await waitFor(() => expect(screen.queryByLabelText(LABEL)).not.toBeInTheDocument());
  });

  it("appears only after scrolling past two viewport heights", () => {
    render(<BackToTop />);
    // Just under 2 viewports — still hidden.
    setViewport(667, 667 * 2 - 1);
    act(() => window.dispatchEvent(new Event("scroll")));
    expect(screen.queryByLabelText(LABEL)).not.toBeInTheDocument();

    // Past 2 viewports, still reading downward — hidden (22/12/2026).
    setViewport(667, 667 * 2 + 40);
    act(() => window.dispatchEvent(new Event("scroll")));
    expect(screen.queryByLabelText(LABEL)).not.toBeInTheDocument();

    // A scroll back up, still past 2 viewports — now visible.
    setViewport(667, 667 * 2 + 10);
    act(() => window.dispatchEvent(new Event("scroll")));
    expect(screen.getByLabelText(LABEL)).toBeInTheDocument();
  });

  // 22/12/2026: on the home «היכרות» band the button sat on the end of a line
  // she was reading. It goes away while she scrolls down, and comes back up.
  it("hides while scrolling down and returns on the way up", () => {
    setViewport(667, 3000);
    render(<BackToTop />);
    expect(screen.getByLabelText(LABEL), "deep on mount (Back restore)").toBeInTheDocument();
    setViewport(667, 3200);
    act(() => window.dispatchEvent(new Event("scroll")));
    expect(screen.queryByLabelText(LABEL), "reading on downward").not.toBeInTheDocument();
    setViewport(667, 3203);
    act(() => window.dispatchEvent(new Event("scroll")));
    expect(screen.queryByLabelText(LABEL), "a 3px jitter changes nothing").not.toBeInTheDocument();
    setViewport(667, 3100);
    act(() => window.dispatchEvent(new Event("scroll")));
    expect(screen.getByLabelText(LABEL), "scrolling back up").toBeInTheDocument();
  });

  // PR 7174 review: a slow scroll moves under the slop every frame; the
  // direction is measured from where it was last decided, so it still counts.
  it("a slow scroll down hides it and a slow scroll up brings it back", () => {
    setViewport(667, 3000);
    render(<BackToTop />);
    for (let y = 3004; y <= 3200; y += 4) {
      setViewport(667, y);
      act(() => window.dispatchEvent(new Event("scroll")));
    }
    expect(screen.queryByLabelText(LABEL), "4px a frame, downward").not.toBeInTheDocument();
    for (let y = 3196; y >= 3100; y -= 4) {
      setViewport(667, y);
      act(() => window.dispatchEvent(new Event("scroll")));
    }
    expect(screen.getByLabelText(LABEL), "4px a frame, upward").toBeInTheDocument();
  });

  it("smooth-scrolls to the top on click (default motion)", () => {
    setViewport(667, 5000);
    render(<BackToTop />);
    act(() => window.dispatchEvent(new Event("scroll")));
    fireEvent.click(screen.getByLabelText(LABEL));
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "smooth" });
  });

  it("jumps instantly (behavior:auto) when prefers-reduced-motion is set", () => {
    window.matchMedia = vi.fn().mockImplementation((query) => ({
      matches: query.includes("reduced-motion"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    setViewport(667, 5000);
    render(<BackToTop />);
    act(() => window.dispatchEvent(new Event("scroll")));
    fireEvent.click(screen.getByLabelText(LABEL));
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "auto" });
  });

  it("uses a logical end-corner position (no physical left/right classes)", () => {
    setViewport(667, 5000);
    render(<BackToTop />);
    act(() => window.dispatchEvent(new Event("scroll")));
    const btn = screen.getByLabelText(LABEL);
    expect(btn.className).toContain("end-4");
    expect(btn.className).not.toMatch(/(^|\s)(left-|right-)/);
  });

  // MEH-2417: hidden while the page footer is in view, so it never covers the
  // footer's utility links. The observer is driven by hand (jsdom has none).
  it("hides while the footer is in view and returns when it leaves", () => {
    let cb;
    let observed = null;
    window.IntersectionObserver = class {
      constructor(fn) { cb = fn; }
      observe(el) { observed = el; }
      disconnect() {}
    };
    // An in-page <footer> FIRST in DOM order — the observer must skip it.
    const articleFooter = document.createElement("footer");
    document.body.appendChild(articleFooter);
    const footer = document.createElement("footer");
    footer.setAttribute("data-site-footer", "");
    document.body.appendChild(footer);
    // finally, not trailing lines: a failed assertion must not leak the
    // stubbed observer or the footer node into the tests after this one.
    try {
      setViewport(667, 5000);
      render(<BackToTop />);
      act(() => window.dispatchEvent(new Event("scroll")));
      expect(screen.getByLabelText(LABEL)).toBeInTheDocument();
      expect(observed).toBe(footer);
      // A fast scroll queues two entries in one call; only the last is current (MEH-4711).
      act(() => cb([{ isIntersecting: false }, { isIntersecting: true }]));
      expect(screen.queryByLabelText(LABEL)).not.toBeInTheDocument();
      act(() => cb([{ isIntersecting: true }, { isIntersecting: false }]));
      expect(screen.getByLabelText(LABEL)).toBeInTheDocument();
    } finally {
      articleFooter.remove();
      footer.remove();
      delete window.IntersectionObserver;
    }
  });

  it("no site footer on the page: nothing is observed and the button still shows", () => {
    const observe = vi.fn();
    window.IntersectionObserver = class {
      observe(el) { observe(el); }
      disconnect() {}
    };
    try {
      setViewport(667, 5000);
      render(<BackToTop />);
      act(() => window.dispatchEvent(new Event("scroll")));
      expect(observe).not.toHaveBeenCalled();
      expect(screen.getByLabelText(LABEL)).toBeInTheDocument();
    } finally {
      delete window.IntersectionObserver;
    }
  });
});
