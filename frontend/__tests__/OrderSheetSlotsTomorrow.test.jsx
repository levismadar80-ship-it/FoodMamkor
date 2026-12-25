/**
 * MEH-4467 — the «tomorrow» day tile starts with a capital in English, like the
 * «Today» tile beside it. The message itself stays lowercase for mid-sentence use.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import en from "../messages/en.json";
import { SlotChoice } from "@/components/public/OrderSheetSlots";

afterEach(() => vi.useRealTimers());

describe("order day tiles in English", () => {
  it("writes Tomorrow with a capital", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-03-10T09:00:00Z"));
    const at = (days) => {
      const start = new Date(Date.now() + days * 86_400_000);
      start.setUTCHours(10, 0, 0, 0);
      return { start: start.toISOString(), end: new Date(start.getTime() + 3_600_000).toISOString() };
    };
    render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Jerusalem">
        <SlotChoice slots={[at(1), at(2)]} value="" onChange={() => {}} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("Tomorrow")).toBeInTheDocument();
    expect(screen.queryByText("tomorrow")).toBeNull();
  });
});
