/**
 * MEH-4467 — the city picker draws its popular cities with PopularCityChips.
 *
 * PopularCityChips.test.jsx checks what the chips do, but the old home markup
 * had the same keys, names and tap size, so a picker that went back to its own
 * list would still pass there. Here the shared component is replaced by a
 * marker: a picker that stops rendering it has no marker and goes red.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("next-intl", () => ({
  useTranslations: (ns) => (key) => (ns ? `${ns}.${key}` : key),
}));
vi.mock("@phosphor-icons/react", () => ({
  X: () => <span />,
  Crosshair: () => <span />,
  CircleNotch: () => <span />,
}));
vi.mock("@/lib/use-focus-return", () => ({ useFocusReturn: () => {} }));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(() => Promise.resolve({ data: [] })) },
}));
vi.mock("@/components/PopularCityChips", () => ({
  default: () => <div data-testid="shared-chips" />,
}));

import LocationModal from "@/components/LocationModal";

describe("popular cities come from the one shared component", () => {
  it("LocationModal renders it", () => {
    render(<LocationModal open onClose={() => {}} onSelectCity={() => {}} />);
    expect(screen.getByTestId("shared-chips")).toBeInTheDocument();
  });
});
