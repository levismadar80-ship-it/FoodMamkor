import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act, screen } from "@testing-library/react";
vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));
import Button from "@/components/ui/Button";
import FocusedFieldInView from "@/components/FocusedFieldInView";

/**
 * Which focused element is moved out from under the header (MEH-4467). That
 * Safari leaves it there, and that the scroll shows it: e2e/flows/88.
 */
const HEADER = 60;
let scrolled;

beforeEach(() => {
  document.documentElement.style.setProperty("--chrome-top", `${HEADER}px`);
  vi.stubGlobal("requestAnimationFrame", (run) => { run(); return 0; });
  scrolled = vi.fn();
  Element.prototype.scrollIntoView = scrolled;
});
afterEach(() => {
  document.documentElement.style.removeProperty("--chrome-top");
  delete Element.prototype.scrollIntoView;
  vi.unstubAllGlobals();
});

function focusAt(top, markup) {
  render(
    <>
      <FocusedFieldInView />
      {markup}
    </>,
  );
  const el = screen.getByTestId("target");
  el.getBoundingClientRect = () => ({ top, bottom: top + 44, height: 44 });
  act(() => el.focus());
}

describe("FocusedFieldInView", () => {
  it("moves a text field that stopped under the header", () => {
    focusAt(-12, <input data-testid="target" aria-label="a" />);
    expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: "nearest", behavior: "instant" });
  });

  it.each([
    ["a field already clear of the header", HEADER, <input key="a" data-testid="target" aria-label="a" />],
    ["a button, which Safari places by itself", -12, <Button key="b" data-testid="target">a</Button>],
    ["a field in a dialog", -12, <div key="c" role="dialog"><input data-testid="target" aria-label="a" /></div>],
    ["a field in a bar that sticks to the top", -12, <div key="d" data-top-bar="always"><input data-testid="target" aria-label="a" /></div>],
  ])("leaves %s", (_name, top, markup) => {
    focusAt(top, markup);
    expect(scrolled).not.toHaveBeenCalled();
  });
});
