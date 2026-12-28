/**
 * «לשתף את הימים הקרובים» on the share screen
 * (components/producer/HandoverWeekShareCard.jsx, lib/handover-week-share.js).
 *
 * 5-state: points/zones 0 → no card · 1 → one line · many → soonest first;
 * a business with site orders → no card (it has «מה יש השבוע»);
 * options but no date (vacation) → the empty sentence, no message.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import HandoverWeekShareCard from "@/components/producer/HandoverWeekShareCard";

vi.mock("next-intl", async (importOriginal) => {
  const orig = await importOriginal();
  const he = (await import("../messages/he.json")).default;
  return {
    ...orig,
    useTranslations: (ns) => orig.createTranslator({ locale: "he", messages: he, namespace: ns }),
  };
});

// Tue 24/11/2026 09:00 Israel.
const NOW = new Date("2026-11-24T07:00:00Z");
const point = (id, label, days, cut = {}) => ({ id, kind: "pickup", label, pickup_days: days, ...cut });
const base = { id: "b1", slug: "meshek-24", name: "משק 24", takes_site_orders: false };
const strip = (s) => s.replace(/[⁨⁩]/g, "");
const text = () => strip(screen.getByTestId("days-share-text").textContent);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  document.documentElement.lang = "he";
});
afterEach(() => vi.useRealTimers());

describe("HandoverWeekShareCard", () => {
  it("no points or zones: no card", () => {
    render(<HandoverWeekShareCard business={base} />);
    expect(screen.queryByTestId("days-share")).toBeNull();
  });

  it("one point: one line with its own cutoff, the reply line and the link", () => {
    const p = { ...base, locations: [point("a", "החקלאים באים", ["שלישי"], { order_cutoff_day: "ראשון", order_cutoff_time: "20:00" })] };
    render(<HandoverWeekShareCard business={p} />);
    const lines = text().split("\n");
    expect(lines[0]).toBe("הימים הקרובים אצל משק 24:");
    expect(lines[1]).toBe("• יום שלישי 1.12: איסוף ב״החקלאים באים״ (מזמינים עד יום ראשון ב-20:00)");
    expect(lines).toContain("להזמנה אפשר לשלוח לנו הודעה כאן בוואטסאפ.");
    expect(lines.at(-1)).toMatch(/^כל הפרטים: https?:\/\/\S+meshek-24/);
  });

  it("a point and a zone: soonest first", () => {
    const p = {
      ...base,
      locations: [point("a", "החקלאים באים", ["שלישי"])],
      delivery_areas: [{ city: "נתניה", zone_name: "השרון", delivery_days: ["חמישי"] }],
    };
    render(<HandoverWeekShareCard business={p} />);
    const lines = text().split("\n");
    expect(lines.slice(1, 3)).toEqual(["• יום חמישי 26.11: משלוח לאזור השרון", "• יום שלישי 1.12: איסוף ב״החקלאים באים״"]);
  });

  it("a business with site orders: no card", () => {
    render(<HandoverWeekShareCard business={{ ...base, takes_site_orders: true, locations: [point("a", "א", ["שלישי"])] }} />);
    expect(screen.queryByTestId("days-share")).toBeNull();
  });

  it("on vacation: says there is nothing to share yet, no message", () => {
    render(<HandoverWeekShareCard business={{ ...base, availability_state: "on_vacation", locations: [point("a", "א", ["שלישי"])] }} />);
    expect(screen.getByTestId("days-share-empty")).toBeInTheDocument();
    expect(screen.queryByTestId("days-share-text")).toBeNull();
  });
});
