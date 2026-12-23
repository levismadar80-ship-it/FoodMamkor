import { render, screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { SkeletonList, SkeletonRows, SkeletonTable, SkeletonForm, SkeletonTiles } from "@/components/Skeleton";

/**
 * MEH-2601 — the four shape skeletons share one contract: a role="status"
 * wrapper, the screen's existing loading copy kept sr-only (so specs that
 * wait for it to leave the DOM still gate correctly), and decorative boxes
 * that carry no text.
 *
 * Shown failing (29/10): SkeletonList rendered with 3 rows while the
 * assertion expected `count` → red; the sr-only span dropped → red;
 * restored → green.
 */
const LABEL = "בטעינה…";

function noVisibleText(status) {
  const sr = status.querySelector(".sr-only");
  return Array.from(status.childNodes)
    .filter((n) => n !== sr)
    .map((n) => n.textContent)
    .join("");
}

describe("shape skeletons", () => {
  it("SkeletonList draws `count` rows, label sr-only, nothing visible", () => {
    render(<SkeletonList count={4} label={LABEL} />);
    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("aria-busy", "true");
    expect(status.querySelector(".sr-only")).toHaveTextContent(LABEL);
    expect(status.querySelectorAll('[aria-hidden="true"]')).toHaveLength(4);
    expect(noVisibleText(status)).toBe("");
  });

  it("SkeletonTable: wide rows carry `cols` cells and the phone stack is capped at 4 cards", () => {
    const { container } = render(<SkeletonTable rows={6} cols={5} label={LABEL} />);
    const wide = container.querySelector('[data-testid="skeleton-table-wide"]');
    // header + 6 rows, each a grid of 5 cells
    expect(wide.children).toHaveLength(7);
    expect(wide.children[1].children).toHaveLength(5);
    const narrow = container.querySelector('[data-testid="skeleton-table-stack"]');
    expect(narrow.children).toHaveLength(4);
    expect(noVisibleText(screen.getByRole("status"))).toBe("");
  });

  it("SkeletonTable with rows=2 draws 2 wide rows and 2 phone cards — the cap only clips above 4", () => {
    const { container } = render(<SkeletonTable rows={2} cols={3} label={LABEL} />);
    expect(container.querySelector('[data-testid="skeleton-table-wide"]').children).toHaveLength(3); // header + 2
    expect(container.querySelector('[data-testid="skeleton-table-stack"]').children).toHaveLength(2);
  });

  it("count=0 / fields=0 render the status wrapper with the label and no boxes (0-state)", () => {
    const { container, unmount } = render(<SkeletonList count={0} label={LABEL} />);
    expect(screen.getByRole("status").querySelector(".sr-only")).toHaveTextContent(LABEL);
    expect(container.querySelectorAll(".skeleton-box")).toHaveLength(0);
    unmount();
    render(<SkeletonForm fields={0} label={LABEL} />);
    expect(screen.getByRole("status").querySelectorAll(".skeleton-box")).toHaveLength(0);
  });

  it("SkeletonForm draws `fields` label+field pairs", () => {
    render(<SkeletonForm fields={3} label={LABEL} />);
    expect(screen.getByRole("status").querySelectorAll('[aria-hidden="true"]')).toHaveLength(3);
  });

  it("SkeletonTiles draws `count` tiles and passes a test id through", () => {
    render(<SkeletonTiles count={4} label={LABEL} testId="admin-home-skeleton" />);
    expect(screen.getByTestId("admin-home-skeleton").querySelectorAll('[aria-hidden="true"]')).toHaveLength(4);
  });

  it("SkeletonRows draws `count` rows of `lines` bars, a thumbnail only when asked", () => {
    const { container, unmount } = render(<SkeletonRows count={2} lines={3} label={LABEL} />);
    const status = screen.getByRole("status");
    expect(status.querySelector(".sr-only")).toHaveTextContent(LABEL);
    expect(status.querySelectorAll('[aria-hidden="true"]')).toHaveLength(2);
    expect(container.querySelectorAll(".skeleton-box")).toHaveLength(6);
    expect(noVisibleText(status)).toBe("");
    unmount();
    render(<SkeletonRows count={1} thumb="w-10 h-10 rounded-full" label={LABEL} />);
    expect(screen.getByRole("status").querySelectorAll(".skeleton-box")).toHaveLength(2);
  });
});
