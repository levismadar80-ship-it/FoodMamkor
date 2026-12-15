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

  // 15/12 (Sapir): the map's «מרחק מהמיקום שלכם» tag was a white bordered pill
  // while home's «איסוף עצמי» was the filled compact one. One look for every
  // applied refinement, whoever renders it.
  it("draws every applied refinement the same way, with a 44px tap target", () => {
    render(
      <NextIntlClientProvider locale="he" messages={{ map: { filter: { aria: he.map.filter.aria } } }}>
        <AppliedFilterPill label="מרחק מהמיקום שלכם" onRemove={() => {}} testId="origin" />
        <AppliedFilterPill label="איסוף עצמי" onRemove={() => {}} testId="service" />
      </NextIntlClientProvider>,
    );
    const looks = ["origin", "service"].map((id) => {
      const button = screen.getByTestId(id);
      const visual = screen.getByTestId(`${id}-visual`);
      expect(button.className).toContain("min-h-11");
      expect(button.className).not.toContain("border");
      return visual.className;
    });
    expect(looks[0]).toBe(looks[1]);
    expect(looks[0]).toContain("bg-primary/10");
  });
});
