import { describe, it, expect, vi } from "vitest";
import { PlainLink } from "./helpers/plain-link";
import { render, screen, cleanup } from "@testing-library/react";

/**
 * MEH-2639 — the three things the sheet's peek row can say, and the one
 * notice that sits above the list.
 *
 * The peek row is the ONLY line a phone shows before the visitor drags the
 * sheet up, so which branch wins is the whole user-visible decision. Each
 * cell below pins one branch AND the absence of the others, because the bug
 * being fixed was a true-but-wrong row ("אין תוצאות לסינון הזה" for a town
 * with no businesses) rather than a missing one.
 */

// Keys through, with params appended, so an interpolation that silently
// drops its value is visible instead of looking like a plain key.
vi.mock("next-intl", () => ({
  useTranslations: () => (k, vals) => (vals ? `${k}|${JSON.stringify(vals)}` : k),
}));
vi.mock("@/components/SheetListSkeleton", () => ({
  default: () => <div data-testid="sheet-skeleton" />,
}));

import MapBottomSheet, { HALF, PEEK } from "@/components/MapBottomSheet";

const base = { snap: 50, onSnapChange: () => {}, count: 0, children: <div data-testid="rows" /> };


describe("MapBottomSheet peek row (MEH-2639)", () => {
  it("city with nothing in it → names the town, and offers NO way to clear", () => {
    render(<MapBottomSheet {...base} count={6} zeroCity="בנימינה" filtered onResetFilters={vi.fn()} />);
    expect(screen.getByTestId("sheet-city-zero")).toHaveTextContent("בנימינה");
    // The discriminating half. `filtered` and `onResetFilters` are BOTH set
    // here, so without the new branch the MEH-2425 filtered-zero row and its
    // reset button would render — which is the bug.
    expect(screen.queryByTestId("sheet-filtered-zero")).toBeNull();
    expect(screen.queryByTestId("sheet-reset-filters")).toBeNull();
    expect(screen.queryByTestId("sheet-count")).toBeNull();
  });

  it("zero because of chips → still the filtered row with its way out", () => {
    const onReset = vi.fn();
    render(<MapBottomSheet {...base} count={0} filtered onResetFilters={onReset} />);
    expect(screen.getByTestId("sheet-filtered-zero")).toBeInTheDocument();
    expect(screen.getByTestId("sheet-reset-filters")).toBeInTheDocument();
    expect(screen.queryByTestId("sheet-city-zero")).toBeNull();
  });

  it("count line claims an area ONLY when an origin is set", () => {
    render(<MapBottomSheet {...base} count={7} hasOrigin />);
    expect(screen.getByTestId("sheet-count")).toHaveTextContent("count_area");
    cleanup();
    render(<MapBottomSheet {...base} count={7} />);
    const plain = screen.getByTestId("sheet-count");
    expect(plain).toHaveTextContent("count|");
    expect(plain).toHaveClass("text-text"); // gold is not for text (30/12/2026)
    // Not merely "contains count" — `count_area` contains it too.
    expect(plain.textContent).not.toContain("count_area");
  });

  it("near-me-empty renders a persistent notice above the rows", () => {
    render(<MapBottomSheet {...base} count={9} nearMeEmpty />);
    const notice = screen.getByTestId("sheet-near-me-empty");
    expect(notice).toHaveTextContent("near_me_empty");
    // It explains the list, so it must sit before it in the DOM.
    expect(notice.compareDocumentPosition(screen.getByTestId("rows")))
      .toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("no near-me notice when the flag is off, and none while loading", () => {
    render(<MapBottomSheet {...base} count={9} />);
    expect(screen.queryByTestId("sheet-near-me-empty")).toBeNull();
    cleanup();
    render(<MapBottomSheet {...base} count={9} nearMeEmpty loading />);
    expect(screen.queryByTestId("sheet-near-me-empty")).toBeNull();
  });
});

describe("MapBottomSheet peek row — failed load (MEH-3198)", () => {
  it("load failed, nothing shown → the failure and a retry, not «no businesses»", async () => {
    const onRetry = vi.fn();
    render(<MapBottomSheet {...base} count={0} loadError onRetry={onRetry} filtered onResetFilters={vi.fn()} />);
    expect(screen.getByTestId("sheet-load-error")).toHaveTextContent("map.errors.load_failed");
    expect(screen.queryByTestId("sheet-count")).toBeNull();
    // Chips are on too: the failure, not the filters, is the cause.
    expect(screen.queryByTestId("sheet-filtered-zero")).toBeNull();
    screen.getByTestId("sheet-retry").click();
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  // Review finding 4: «נסו שוב» is the shared ui/Button (its focus-ring and
  // ≥44px touch class), not a raw <button>. Red on the hand-written button.
  it("load failed: «נסו שוב» is the shared Button", () => {
    render(<MapBottomSheet {...base} count={0} loadError onRetry={vi.fn()} />);
    const retry = screen.getByTestId("sheet-retry");
    expect(retry.tagName).toBe("BUTTON");
    expect(retry).toHaveAttribute("type", "button");
    expect(retry).toHaveClass("focus-ring", "min-h-touch", "text-primary");
  });

  it("load failed but rows are still on screen → the normal count", () => {
    render(<MapBottomSheet {...base} count={4} loadError onRetry={vi.fn()} />);
    expect(screen.queryByTestId("sheet-load-error")).toBeNull();
    expect(screen.getByTestId("sheet-count")).toBeInTheDocument();
  });
});

// MEH-4467 (WCAG 2.4.11): PEEK shows no part of the list, so Tab used to move
// through businesses nobody could see.
describe("MapBottomSheet: keyboard focus opens the list", () => {
  const withSheet = (snap) => {
    const onSnapChange = vi.fn();
    render(<MapBottomSheet {...base} snap={snap} onSnapChange={onSnapChange} count={1}><PlainLink href="/x">row</PlainLink></MapBottomSheet>);
    const row = screen.getByRole("link", { name: "row" });
    // jsdom does not track keyboard modality; the browser answers this.
    vi.spyOn(row, "matches").mockImplementation((q) => q === ":focus-visible");
    row.focus();
    return onSnapChange;
  };
  it("closed → opens to half", () => {
    expect(withSheet(PEEK)).toHaveBeenCalledWith(HALF);
  });
  it("already open → stays", () => {
    expect(withSheet(HALF)).not.toHaveBeenCalled();
  });
});
