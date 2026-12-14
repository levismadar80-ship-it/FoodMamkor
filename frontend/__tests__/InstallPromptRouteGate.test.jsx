import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, act, fireEvent } from "@testing-library/react";
import InstallPrompt, { InstallMenuAction } from "@/components/InstallPrompt";

vi.mock("next-intl", () => {
  const t = (key) => key;
  t.rich = (key) => key;
  return { useTranslations: () => t };
});

const apple = () => Object.defineProperty(navigator, "userAgent", { value: "iPhone Mobile Safari", configurable: true });
beforeEach(() => {
  vi.useFakeTimers();
  apple();
  window.matchMedia = vi.fn().mockReturnValue({ matches: false });
});
afterEach(() => {
  window.dispatchEvent(new Event("appinstalled"));
  cleanup();
  vi.useRealTimers();
});

describe("install is a user-initiated account action, never a timed overlay", () => {
  it("has no global install UI even after time has elapsed", () => {
    render(<InstallPrompt />);
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText("ios_instructions")).toBeNull();
  });

  it("shows iOS instructions only after choosing the install menu action", () => {
    render(<InstallMenuAction />);
    const button = screen.getByRole("button", { name: "aria_label" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("ios_instructions")).toBeNull();
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("status")).toHaveTextContent("ios_instructions");
  });

  it("offers nothing in an installed standalone app", () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: true });
    render(<InstallMenuAction />);
    expect(screen.queryByTestId("install-menu-action")).toBeNull();
  });

  it("waits for a native prompt on other platforms and only invokes it on click", () => {
    Object.defineProperty(navigator, "userAgent", { value: "Android Chrome", configurable: true });
    render(<><InstallPrompt /><InstallMenuAction /></>);
    expect(screen.queryByTestId("install-menu-action")).toBeNull();
    const prompt = vi.fn().mockResolvedValue(undefined);
    const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt });
    act(() => { window.dispatchEvent(event); });
    expect(event.defaultPrevented).toBe(true);
    expect(prompt).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "aria_label" }));
    expect(prompt).toHaveBeenCalledTimes(1);
  });
});
