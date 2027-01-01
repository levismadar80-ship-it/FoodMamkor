/**
 * MEH-4467 — in a week of hours, «סגור» stands on one line with the name of
 * its day. Both are centred in a box of their own, so the two boxes are one
 * height, on a phone and on a computer; they were 44 and 34, then 32 and 44.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import LocationHoursField from "@/app/[locale]/producer/dashboard/edit/LocationHoursField";
import OrderWindowEditor from "@/app/[locale]/producer/dashboard/edit/OrderWindowEditor";

vi.mock("next-intl", () => {
  const t = (key) => key;
  return { useTranslations: () => t, useLocale: () => "he" };
});
vi.mock("@/lib/api", () => ({ default: { put: vi.fn() } }));

const heights = (el) => [...el.classList].filter((c) => /^(md:)?min-h-/.test(c)).sort();

describe("a closed day in a week of hours", () => {
  it.each([
    ["visiting hours", <LocationHoursField key="a" value="" onChange={() => {}} onValidityChange={() => {}} />, "closed_day"],
    ["hours for orders", <OrderWindowEditor key="b" profile={{ order_window: {} }} onSave={() => {}} />, "toggle_closed"],
  ])("%s: the word is as tall as the row of its day", (_name, screenOf, word) => {
    render(screenOf);
    const closed = screen.getAllByText(word);
    expect(closed).toHaveLength(7);
    const days = screen.getAllByRole("checkbox");
    expect(days).toHaveLength(7);
    for (const [i, el] of closed.entries()) {
      const [day] = days[i].labels;
      expect(heights(day).length).toBe(2);
      expect(heights(el)).toEqual(heights(day));
    }
  });
});
