import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

/**
 * Copy buttons turn into a check (Sapir 07/12/2026, thread «Add small
 * delightful touches to the site»). ui/CopyLabel draws the copy icon at rest
 * and a check that pops in once the text really reached the clipboard; the
 * words are the caller's, unchanged.
 */

vi.mock("next-intl", () => ({
  useTranslations: () => (key) => key,
}));

const { copyMock, toastError } = vi.hoisted(() => ({ copyMock: vi.fn(), toastError: vi.fn() }));
vi.mock("@/lib/clipboard", () => ({ copyOrThrow: (...a) => copyMock(...a), copyText: (...a) => copyMock(...a) }));
vi.mock("@/lib/toast", () => ({ showToast: { error: (...a) => toastError(...a), success: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/share-link", () => ({ shareOrCopy: vi.fn() }));
vi.mock("@/lib/env", () => ({ SITE_URL: "https://example.test" }));

import CopyLabel from "@/components/ui/CopyLabel";
import VanityLinkCard from "@/components/producer/VanityLinkCard";

const icon = (root) => root.querySelector("[data-copy-icon]")?.getAttribute("data-copy-icon");

describe("CopyLabel", () => {
  it("at rest: the copy icon and the idle words", () => {
    const { container } = render(<CopyLabel copied={false} label="העתקה" copiedLabel="הועתק" />);
    expect(icon(container)).toBe("copy");
    expect(container.textContent).toBe("העתקה");
  });

  it("after a copy: the check, with the pop, and the copied words", () => {
    const { container } = render(<CopyLabel copied label="העתקה" copiedLabel="הועתק" />);
    expect(icon(container)).toBe("check");
    expect(container.querySelector("[data-copy-icon]").getAttribute("class")).toContain("copy-check-pop");
    expect(container.textContent).toBe("הועתק");
  });

  it("the icons are hidden from screen readers; the words name the button", () => {
    const { container } = render(<CopyLabel copied label="a" copiedLabel="b" />);
    expect(container.querySelector("[data-copy-icon]").getAttribute("aria-hidden")).toBe("true");
  });
});

describe("a real copy button uses it", () => {
  beforeEach(() => {
    copyMock.mockReset();
    toastError.mockReset();
  });

  it("the dashboard link card turns into the check after a copy, and only then", async () => {
    copyMock.mockResolvedValue(true);
    render(<VanityLinkCard slug="shaked" />);
    const button = screen.getByTestId("vanity-copy");
    expect(icon(button)).toBe("copy");
    fireEvent.click(button);
    await waitFor(() => expect(icon(button)).toBe("check"));
    expect(button.textContent).toBe("copied");
  });

  it("a failed copy keeps the copy icon", async () => {
    copyMock.mockImplementation(() => {
      const refused = Promise.reject(new Error("blocked"));
      refused.catch(() => {}); // the component's own catch is asserted below
      return refused;
    });
    render(<VanityLinkCard slug="shaked" />);
    const button = screen.getByTestId("vanity-copy");
    fireEvent.click(button);
    await waitFor(() => expect(toastError).toHaveBeenCalledTimes(1));
    expect(icon(button)).toBe("copy");
  });
});
