/**
 * MEH-2733 — the printable counter card was reachable from nowhere, and its
 * fixed 148mm width overflowed a 375px phone.
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";

// MEH-4314: the brand row reads the business name; no signed-in user here.
vi.mock("@/lib/use-api", () => ({ useUserApi: () => ({ data: undefined }) }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
vi.mock("next-intl/server", () => ({
  setRequestLocale: () => {},
  getTranslations: async (scope) => (key) => `${scope}.${key}`,
}));
vi.mock("@/lib/rescue", () => ({ rescueBagsEnabled: () => true }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));

import RescueSettings from "@/components/dashboard/RescueSettings";
import { RESCUE_GUIDE_PATH } from "@/lib/tool-guides";
import he from "../messages/he.json";
import { renderHe } from "./helpers/render-with-he";
import CounterCardPage from "@/app/[locale]/producer/dashboard/rescue/counter-card/page";

describe("MEH-2733 counter card link + width", () => {
  // MEH-4480: the link is a row of the screen's settings, with the other
  // things that are set once.
  it.each([
    ["no weekly schedule yet", [], he.rescue.dashboard.schedule_none],
    ["one point with a schedule", [{ schedule: {} }], "נקודה אחת עם לוח"],
    ["schedules not read", null, ""],
  ])("the settings link to the counter card, the schedule and the guide (%s)", (_name, schedules, sub) => {
    renderHe(<RescueSettings contents={null} onSave={() => {}} schedules={schedules} scheduleLabel="הלוח" guideLabel="המדריך" notice={null} />);
    expect(screen.getByTestId("rescue-counter-card-link").getAttribute("href")).toBe("/producer/dashboard/rescue/counter-card");
    expect(screen.getByTestId("rescue-guide-link").getAttribute("href")).toBe(RESCUE_GUIDE_PATH);
    const schedule = screen.getByTestId("rescue-schedule-edit-link");
    expect(schedule.getAttribute("href")).toBe("/producer/dashboard/rescue/schedule");
    expect(schedule.textContent).toBe(`הלוח${sub}`);
  });

  it("the counter card links back, hidden on paper", async () => {
    renderHe(await CounterCardPage({ params: Promise.resolve({ locale: "he" }) }));
    const back = screen.getByRole("link", { name: /rescue\.counter_card\.back/ });
    expect(back.getAttribute("href")).toBe("/producer/dashboard/rescue");
    expect(back.closest(".print\\:hidden")).not.toBeNull();
  });

  // Until 29/12/2026 the page only said «Ctrl+P», the one print page with no button.
  it("a button prints it, and is not on the paper", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    renderHe(await CounterCardPage({ params: Promise.resolve({ locale: "he" }) }));
    const button = screen.getByTestId("counter-card-print");
    expect(button.className).toContain("print:hidden");
    fireEvent.click(button);
    expect(print).toHaveBeenCalledTimes(1);
    print.mockRestore();
  });

  it("the card is capped at 148mm on screen, not fixed to it", async () => {
    renderHe(await CounterCardPage({ params: Promise.resolve({ locale: "he" }) }));
    const card = screen.getByTestId("rescue-counter-card").querySelector("article");
    expect(card.style.width).not.toBe("148mm");
    expect(card.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["w-full", "max-w-[148mm]", "print:w-[148mm]"]),
    );
  });
});
