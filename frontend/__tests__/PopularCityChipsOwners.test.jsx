/**
 * MEH-4467 — both city pickers draw their popular cities with PopularCityChips.
 *
 * PopularCityChips.test.jsx checks what the chips do, but the old home markup
 * had the same keys, names and tap size, so a picker that went back to its own
 * list would still pass there. Here the shared component is replaced by a
 * marker: a picker that stops rendering it has no marker and goes red. The
 * /map picker must also ask for the 2×2 grid (its dialog is too narrow for
 * one row of four, which wrapped 3+1).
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
  default: ({ grid = false }) => <div data-testid="shared-chips" data-grid={String(grid)} />,
}));

import LocationModal from "@/components/LocationModalDialog"; // the dialog itself; LocationModal.jsx is its lazy door
import CityPickerModal from "@/app/[locale]/map/components/CityPickerModal";

describe("popular cities come from the one shared component", () => {
  it("home LocationModal renders it, as one row from sm", () => {
    render(<LocationModal open onClose={() => {}} onSelectCity={() => {}} />);
    expect(screen.getByTestId("shared-chips")).toHaveAttribute("data-grid", "false");
  });

  it("/map CityPickerModal renders it as a 2×2 grid", () => {
    render(<CityPickerModal open onClose={() => {}} onSelectCity={() => {}} />);
    expect(screen.getByTestId("shared-chips")).toHaveAttribute("data-grid", "true");
  });
});
