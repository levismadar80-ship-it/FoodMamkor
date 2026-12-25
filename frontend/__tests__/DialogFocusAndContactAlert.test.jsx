import { describe, it, expect, vi } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import ReportInfoModal from "@/components/ReportInfoModal";
import CategoryRequestModal from "@/components/CategoryRequestModal";

/**
 * Skills sweep 24/12 (03#8). `autoFocus` moved focus into the dialog before
 * useDialogFocus noted who opened it, so closing left focus nowhere.
 */
vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));
vi.mock("@/lib/auth-context", () => ({ useOptionalAuth: () => null, useAuth: () => ({ user: null }) }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn(), get: vi.fn().mockResolvedValue({ data: [] }) } }));

function Harness({ Modal }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        opener
      </button>
      <Modal open={open} onClose={() => setOpen(false)} producerSlug="x" />
    </>
  );
}

describe.each([
  ["ReportInfoModal", ReportInfoModal],
  ["CategoryRequestModal", CategoryRequestModal],
])("%s", (_name, Modal) => {
  it("gives focus back to the button that opened it", () => {
    render(<Harness Modal={Modal} />);
    const opener = screen.getByRole("button", { name: "opener" });
    opener.focus();
    fireEvent.click(opener);
    expect(screen.getByRole("dialog")).toContainElement(document.activeElement);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(opener).toHaveFocus();
  });
});
