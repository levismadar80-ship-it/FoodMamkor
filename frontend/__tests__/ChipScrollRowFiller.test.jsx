import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import { useLayoutEffect, useRef } from "react";
import ChipScrollRow from "@/components/ChipScrollRow";

// MEH-1545 / MEH-1572 / MEH-4467: the end spacer (56px) is mounted only while
// the row overflows, and the row tells the scroll hook about that filler so the
// spacer alone never reads as overflow. The filler must be declared in the
// same commit that mounts the spacer. A ref written during render was one
// render late, and with no later render the hook kept measuring with 0.
const committedFiller = [];
vi.mock("@/hooks/useScrollAffordance", () => ({
  default: function useScrollAffordance(opts) {
    const scrollRef = useRef(null);
    useLayoutEffect(() => {
      committedFiller.push({
        px: opts?.trailingFillerPx ?? 0,
        spacerMounted:
          scrollRef.current?.lastElementChild?.matches('div.w-12[aria-hidden="true"]') ?? false,
      });
    });
    return {
      scrollRef,
      showArrows: false,
      canScrollStart: false,
      canScrollEnd: true,
      hasOverflow: true,
    };
  },
  ScrollArrows: () => null,
}));
vi.mock("next-intl", () => ({ useTranslations: () => (k) => k }));

const CHIPS = [
  { key: "all", label: "כל" },
  { key: "bread", label: "לחמים ואפייה" },
];

describe("ChipScrollRow trailing filler (MEH-4467)", () => {
  it("an overflowing row declares its 56px end spacer in the first commit", () => {
    committedFiller.length = 0;
    render(<ChipScrollRow variant="category" activeKey="all" chips={CHIPS} onChipClick={() => {}} />);
    expect(committedFiller[0]).toEqual({ px: 56, spacerMounted: true });
  });
});
