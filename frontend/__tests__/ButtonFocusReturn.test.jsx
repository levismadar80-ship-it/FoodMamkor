/**
 * MEH-4467 — a button that was pressed gets its focus back once it stops
 * loading; a focus the person moved themselves stays where they put it.
 */
import { describe, it, expect } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import Button from "@/components/ui/Button";

const ui = (loading) => (
  <NextIntlClientProvider locale="he" messages={he}>
    <input aria-label="other" />
    <Button loading={loading}>send</Button>
  </NextIntlClientProvider>
);

function pressed() {
  const view = render(ui(false));
  const button = screen.getByRole("button");
  button.focus();
  fireEvent.click(button);
  view.rerender(ui(true));
  return { view, button };
}

describe("<Button> focus after loading", () => {
  it("comes back when the browser dropped it on the disabled button", () => {
    const { view, button } = pressed();
    button.blur();
    view.rerender(ui(false));
    expect(document.activeElement).toBe(button);
  });

  it("stays where the person moved it", () => {
    const { view } = pressed();
    const other = screen.getByLabelText("other");
    other.focus();
    view.rerender(ui(false));
    expect(document.activeElement).toBe(other);
  });
});
