// MEH-4129: a caller's ref must not replace FadeInSection's own ref.
// v1.5.28 shipped ProducerSections passing ref={...}; under React 19 the ref
// sat in `rest`, overrode the internal one, and useInView observed nothing,
// so the business page «אודות» stayed at opacity 0.
import { render, act } from "@testing-library/react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createRef } from "react";
import FadeInSection from "@/components/FadeInSection";

vi.mock("@/lib/route-memory", () => ({ useRevealSkip: () => false }));

/** IntersectionObserver that reports every observed node as fully in view. */
let observed;
let OriginalIO;
beforeEach(() => {
  observed = [];
  OriginalIO = globalThis.IntersectionObserver;
  globalThis.IntersectionObserver = class {
    constructor(cb) { this.cb = cb; }
    observe(el) {
      observed.push(el);
      this.cb([{ target: el, isIntersecting: true, intersectionRatio: 1 }], this);
    }
    unobserve() {}
    disconnect() {}
    takeRecords() { return []; }
  };
});
afterEach(() => { globalThis.IntersectionObserver = OriginalIO; });

describe("FadeInSection with a caller ref (MEH-4129)", () => {
  it("callback ref: the block is observed, revealed, and the callback gets the node", async () => {
    let got = null;
    const { container } = render(
      <FadeInSection as="section" id="section-bio" ref={(el) => { got = el; }}>
        <p>about</p>
      </FadeInSection>,
    );
    await act(async () => {});
    const el = container.querySelector("#section-bio");
    expect(observed).toContain(el);
    expect(el.classList.contains("reveal-shown")).toBe(true);
    expect(got).toBe(el);
  });

  it("object ref: the block is revealed and the ref holds the node", async () => {
    const r = createRef();
    const { container } = render(<FadeInSection ref={r}><p>x</p></FadeInSection>);
    await act(async () => {});
    const el = container.firstElementChild;
    expect(el.classList.contains("reveal-shown")).toBe(true);
    expect(r.current).toBe(el);
  });

  it("no caller ref: still revealed", async () => {
    const { container } = render(<FadeInSection><p>x</p></FadeInSection>);
    await act(async () => {});
    expect(container.firstElementChild.classList.contains("reveal-shown")).toBe(true);
  });
});
