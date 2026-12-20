import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import LocationModal from "@/components/LocationModal";

// MEH-3080: LocationModal.jsx is only the door of the window (a lazy chunk), so
// /map and /producers do not carry the window before it is opened.
vi.mock("next-intl", () => ({
  useTranslations: (ns) => (key) => (ns ? `${ns}.${key}` : key),
}));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(() => Promise.resolve({ data: [] })) },
}));

describe("LocationModal door", () => {
  it("draws nothing while closed", () => {
    const { container } = render(<LocationModal open={false} onClose={() => {}} onSelectCity={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("draws the window once it is open and its chunk has loaded", async () => {
    // Load the chunk first: its cold import is the slow part, not what is asserted.
    await import("@/components/LocationModalDialog");
    render(<LocationModal open onClose={() => {}} onSelectCity={() => {}} />);
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });
});
