// Sapir 23/12: on iPhone the instruction shows the share glyph, not the word
// «שיתוף», and stays one short line. The word remains the icon's name.
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";
import { InstallMenuAction } from "@/components/InstallPrompt";

describe("iPhone install instructions", () => {
  it("draw the share icon in place of the word", () => {
    Object.defineProperty(navigator, "userAgent", { value: "iPhone Mobile Safari", configurable: true });
    window.matchMedia = vi.fn().mockReturnValue({ matches: false });
    render(
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <ul><InstallMenuAction /></ul>
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: he.modals.install_prompt.title }));
    const status = screen.getByRole("status");
    expect(status.querySelector("svg[role='img'][aria-label='שיתוף']")).not.toBeNull();
    expect(status.textContent).not.toContain("שיתוף");
    expect(status.textContent).toContain("הוסף למסך הבית");
  });
});
