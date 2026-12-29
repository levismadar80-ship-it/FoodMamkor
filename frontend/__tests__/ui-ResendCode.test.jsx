import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));

import ResendCode from "@/components/ui/ResendCode";

const texts = { sendText: "שלחו קוד", againText: "שליחה חוזרת", waitText: "בעוד 30 שניות", sendingText: "שולחים…" };

describe("ui/ResendCode", () => {
  it("offers a first send, then a send again", () => {
    const onSend = vi.fn();
    const { rerender } = render(<ResendCode seconds={0} sent={false} sending={false} onSend={onSend} {...texts} testId="r" />);
    const button = screen.getByRole("button", { name: "שלחו קוד" });
    expect(button).toHaveClass("min-h-touch", "text-sm", "rounded-full");
    fireEvent.click(button);
    expect(onSend).toHaveBeenCalledTimes(1);
    rerender(<ResendCode seconds={0} sent sending={false} onSend={onSend} {...texts} testId="r" />);
    expect(screen.getByTestId("r")).toHaveAccessibleName("שליחה חוזרת");
  });

  it("while waiting shows a line in the button's height, not a button", () => {
    render(<ResendCode seconds={30} sent sending={false} onSend={() => {}} {...texts} testId="r" className="w-full" />);
    expect(screen.queryByRole("button")).toBeNull();
    const line = screen.getByTestId("r");
    expect(line).toHaveTextContent("בעוד 30 שניות");
    expect(line).toHaveClass("min-h-touch", "text-fg-muted", "border-transparent", "w-full");
    expect(line).not.toHaveAttribute("aria-live");
  });

  it("while sending is busy and says so", () => {
    render(<ResendCode seconds={0} sent={false} sending onSend={() => {}} {...texts} />);
    const button = screen.getByRole("button");
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toHaveTextContent("שולחים…");
  });
});
