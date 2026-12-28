import { act, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { useRef } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import he from "../messages/he.json";
import { useStickyBar } from "@/app/[locale]/producer/[id]/hooks/useStickyBar";
import JoinStickyBar from "@/components/join/JoinStickyBar";
import { useInView } from "@/components/RegistrationOverlays";

// MEH-4821: a button that scrolled under the sticky header can't be pressed,
// so the floating bar must already be there. Before, every bar waited for the
// button (or the whole card around it) to leave the screen: 72-190px of scroll
// on an iPhone with no button at all. This observer computes from rectangles
// and rootMargin, as the browser does.
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null, loading: false }) }));

const HEADER = 61;
const SCREEN = 660;
let live;
beforeEach(() => {
  live = new Set();
  document.documentElement.style.setProperty("--chrome-top", `${HEADER}px`);
  vi.stubGlobal("IntersectionObserver", class {
    constructor(cb, { rootMargin = "0px 0px 0px 0px" } = {}) {
      const [top, , bottom] = rootMargin.split(" ").map((v) => parseFloat(v));
      this.check = () => {
        const r = this.el.getBoundingClientRect();
        cb([{ isIntersecting: r.bottom > -top && r.top < SCREEN + bottom, boundingClientRect: r, rootBounds: null }]);
      };
    }
    observe(el) { this.el = el; live.add(this); }
    disconnect() { live.delete(this); }
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.style.removeProperty("--chrome-top");
});

/** Puts the 48px button at `top`; the card around it goes on for 250px more. */
function scrollTo(top) {
  const box = (from, height) => () => ({ top: from, bottom: from + height, height });
  screen.getByTestId("button").getBoundingClientRect = box(top, 48);
  const card = screen.queryByTestId("card");
  if (card) card.getBoundingClientRect = box(top - 20, 318);
  act(() => live.forEach((io) => io.check()));
}

function BusinessPage() {
  const { inlineCTARef, isBarVisible } = useStickyBar({ producerId: "p1" });
  return (
    <div ref={inlineCTARef} data-testid="card">
      <button data-inline-cta="" data-testid="button" /> {/* eslint-disable-line design-system/no-html-button -- a test double, not a control on the site */}
      <output data-testid="bar">{String(isBarVisible)}</output>
    </div>
  );
}

function EventPage() {
  const ref = useRef(null);
  const inView = useInView(ref);
  return (
    <div ref={ref} data-testid="card">
      <button data-inline-cta="" data-testid="button" /> {/* eslint-disable-line design-system/no-html-button -- a test double, not a control on the site */}
      <output data-testid="bar">{String(inView === false)}</output>
    </div>
  );
}

function JoinPage() {
  return (
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <span data-join-hero-cta="" data-testid="button" />
      <JoinStickyBar />
    </NextIntlClientProvider>
  );
}

it.each([
  ["business page", BusinessPage, () => screen.getByTestId("bar").textContent],
  ["event, workshop, group buy, rescue bag", EventPage, () => screen.getByTestId("bar").textContent],
  ["/join", JoinPage, () => screen.getByTestId("join-sticky-bar").dataset.visible],
])("%s: the bar is there from the moment the button is under the header, and leaves when it is back", (_name, Page, shown) => {
  render(<Page />);
  scrollTo(300);
  expect(shown()).toBe("false");
  scrollTo(HEADER); // all of it showing, right below the header
  expect(shown()).toBe("false");
  scrollTo(HEADER - 30); // 18 of 48px left
  expect(shown()).toBe("true");
  scrollTo(HEADER - 48); // under the header, still on the screen
  expect(shown()).toBe("true");
  scrollTo(HEADER);
  expect(shown()).toBe("false");
});

// An admin's page paints with the contact button and gets «להזמנה» once the
// menu answers. The bar must follow the new button, not the removed one.
it("business page: the card swaps its button and the bar watches the new one", () => {
  function Swap({ orders }) {
    const { inlineCTARef, isBarVisible } = useStickyBar({ producerId: "p1", buttonKey: orders });
    return (
      <div ref={inlineCTARef}>
        <button key={String(orders)} data-inline-cta="" data-testid="button" /> {/* eslint-disable-line design-system/no-html-button -- a test double, not a control on the site */}
        <output data-testid="bar">{String(isBarVisible)}</output>
      </div>
    );
  }
  const { rerender } = render(<Swap orders={false} />);
  scrollTo(300);
  rerender(<Swap orders />);
  expect([...live].map((io) => io.el)).toEqual([screen.getByTestId("button")]);
  scrollTo(300);
  expect(screen.getByTestId("bar").textContent).toBe("false");
});
