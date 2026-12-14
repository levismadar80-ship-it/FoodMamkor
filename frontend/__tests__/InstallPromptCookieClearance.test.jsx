import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import InstallPrompt, { InstallMenuAction } from "@/components/InstallPrompt";

vi.mock("next-intl", () => {
  const translate = (key) => key;
  translate.rich = (key) => key;
  return { useTranslations: () => translate };
});

describe("The install action does not compete with cookie consent", () => {
  it("the manual iPhone instructions stay in the account menu, not in a portaled banner", () => {
    Object.defineProperty(navigator, "userAgent", { value: "iPhone Mobile Safari", configurable: true });
    render(<>
      <button>Cookie consent</button>
      <InstallPrompt />
      <ul aria-label="Account"><InstallMenuAction /></ul>
    </>);
    fireEvent.click(screen.getByRole("button", { name: "aria_label" }));
    expect(screen.getByRole("list", { name: "Account" })).toContainElement(screen.getByRole("status"));
    expect(screen.getByRole("button", { name: "Cookie consent" })).toBeVisible();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
