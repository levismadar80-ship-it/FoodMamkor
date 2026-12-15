import { render, screen, fireEvent, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import AppliedFilterPill from "@/components/AppliedFilterPill";
import he from "../messages/he.json";

describe("applied filters", () => {
  it("names each active value in Hebrew and clears only that value", () => {
    const clearCity = vi.fn();
    const clearStatus = vi.fn();
    const { container } = render(
      <NextIntlClientProvider locale="he" messages={{ map: { filter: { aria: he.map.filter.aria } } }}>
        <div dir="rtl" data-testid="scope">
          <AppliedFilterPill label="זכרון יעקב" onRemove={clearCity} />
          <AppliedFilterPill label="הגיעו ליעד" onRemove={clearStatus} />
        </div>
      </NextIntlClientProvider>,
    );
    expect(container.querySelector("[dir=rtl]")).not.toBeNull();
    const scope = within(screen.getByTestId("scope"));
    const city = scope.getByRole("button", { name: /זכרון יעקב/ });
    expect(city.type).toBe("button");
    expect(scope.getByRole("button", { name: /הגיעו ליעד/ })).toBeVisible();
    fireEvent.click(city);
    expect(clearCity).toHaveBeenCalledOnce();
    expect(clearStatus).not.toHaveBeenCalled();
  });
});
