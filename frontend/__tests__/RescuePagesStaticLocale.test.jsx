/**
 * MEH-4085: the three surprise-bag dashboard pages set the locale from their
 * params before they ask for a translation. Without that next-intl reads it
 * from the request, the page blocks, and the build fails once the pilot is
 * switched on. CI builds with the pilot off, so only this test sees it there.
 */
import { describe, it, expect, vi } from "vitest";

const calls = vi.hoisted(() => /** @type {string[]} */ ([]));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
vi.mock("next-intl/server", () => ({
  setRequestLocale: (locale) => calls.push(`set:${locale}`),
  getTranslations: async () => {
    calls.push("translate");
    return (key) => key;
  },
}));
vi.mock("@/lib/rescue", () => ({ rescueBagsEnabled: () => true }));
vi.mock("@/components/dashboard/RescueTab", () => ({ default: () => null }));
vi.mock("@/components/dashboard/RescueScheduleForm", () => ({ default: () => null }));
vi.mock("@/i18n/navigation", () => ({ Link: () => null }));

import CounterCardPage from "@/app/[locale]/producer/dashboard/rescue/counter-card/page";
import RescueDashboardPage from "@/app/[locale]/producer/dashboard/rescue/page";
import RescueSchedulePage from "@/app/[locale]/producer/dashboard/rescue/schedule/page";

describe("surprise-bag dashboard pages (MEH-4085)", () => {
  it.each([
    ["dashboard", RescueDashboardPage],
    ["counter card", CounterCardPage],
    ["schedule", RescueSchedulePage],
  ])("%s sets the locale before the first translation", async (_name, Page) => {
    calls.length = 0;
    await Page({ params: Promise.resolve({ locale: "en" }) });
    expect(calls.slice(0, 2)).toEqual(["set:en", "translate"]);
  });
});
