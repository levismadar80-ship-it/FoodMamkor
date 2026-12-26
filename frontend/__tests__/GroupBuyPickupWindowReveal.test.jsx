/** The window error is brought to the screen: it is far above the button that was pressed. */
import { it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import GroupBuyPickupWindowFields from "@/components/group-buy/GroupBuyPickupWindowFields";

it("a window error scrolls itself into view when it appears", () => {
  const seen = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
  const view = (error) => (
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <GroupBuyPickupWindowFields start="" endTime="10:00" onStart={() => {}} onEnd={() => {}} error={error} />
    </NextIntlClientProvider>
  );
  const { rerender } = render(view(null));
  expect(seen).not.toHaveBeenCalled();
  rerender(view("pickup_window_both"));
  expect(seen.mock.contexts[0]).toBe(screen.getByTestId("gb-pickup-window-error"));
});
