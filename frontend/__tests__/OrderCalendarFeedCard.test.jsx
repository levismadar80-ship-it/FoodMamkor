/**
 * MEH-3962 — «ההזמנות ביומן שלכם»: the owner's private calendar link.
 *
 * States: no link (one button) / a link just made (the link, copy, Google,
 * iPhone, the "don't share" note) / a live link not shown (make a new one,
 * turn it off) / turned off (back to the one button) / a failed read (error
 * and retry). Rendered with the real he.json.
 *
 * Discrimination (run 09/12): leave the card «active» after «הפסקת הקישור» →
 * the turn-off case goes red;
 * point the Google button at the https link instead of webcal: → the
 * googleHref case goes red;
 * hide the card again while a retry reads (the old `return null`) → the retry
 * case goes red.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
import api from "@/lib/api";
import OrderCalendarFeedCard from "@/components/dashboard/orders/OrderCalendarFeedCard";
import { googleHref, webcalHref } from "@/lib/calendar-links";
import { confirmAsked } from "./helpers/ask-first";

const LINK = "https://mehamakor.co.il/api/calendar/orders/abc_DEF-123.ics";

function renderCard() {
  return render(
    <NextIntlClientProvider locale="he" messages={he}>
      <OrderCalendarFeedCard />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(api.get).mockReset();
  vi.mocked(api.post).mockReset();
  vi.mocked(api.delete).mockReset();
});

describe("OrderCalendarFeedCard", () => {
  it("offers one button while there is no link, and shows the link once made", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { active: false, created_at: null } });
    vi.mocked(api.post).mockResolvedValue({ data: { url: LINK } });
    renderCard();
    fireEvent.click(await screen.findByTestId("orders-feed-make"));
    expect(await screen.findByTestId("orders-feed-url")).toHaveTextContent(LINK);
    expect(screen.getByTestId("orders-feed-url")).toHaveAttribute("data-clarity-mask", "true");
    expect(screen.getByTestId("orders-feed-google")).toHaveTextContent("הוספה ליומן Google");
    expect(screen.getByTestId("orders-feed-iphone")).toHaveTextContent("הוספה ליומן באייפון");
    expect(screen.getByText(/אל תשתפו אותו/)).toBeInTheDocument();
    expect(screen.queryByTestId("orders-feed-make")).toBeNull();
  });

  it("a live link is not shown again: make a new one or turn it off", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { active: true, created_at: "2026-12-09T10:00:00" } });
    vi.mocked(api.delete).mockResolvedValue({ data: null });
    renderCard();
    expect(await screen.findByTestId("orders-feed-active")).toHaveTextContent("והקודם יפסיק לעבוד");
    expect(screen.queryByTestId("orders-feed-url")).toBeNull();
    fireEvent.click(screen.getByTestId("orders-feed-stop"));
    confirmAsked(api.delete);
    expect(await screen.findByTestId("orders-feed-make")).toBeInTheDocument();
    expect(api.delete).toHaveBeenCalledWith("/producers/me/orders-calendar");
  });

  it("a failed read shows the error and tries again", async () => {
    vi.mocked(api.get)
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValue({ data: { active: false, created_at: null } });
    renderCard();
    expect(await screen.findByTestId("orders-feed-error")).toBeInTheDocument();
    let answer = () => {};
    vi.mocked(api.get).mockReturnValueOnce(new Promise((ok) => { answer = () => ok({ data: { active: false, created_at: null } }); }));
    fireEvent.click(screen.getByRole("button", { name: he.dashboard.producer.orders.retry }));
    // While the second read is on its way the card stays, its button waiting.
    expect(screen.getByTestId("orders-feed")).toBeInTheDocument();
    expect(screen.getByTestId("orders-feed-make")).toBeDisabled();
    answer();
    await waitFor(() => expect(screen.getByTestId("orders-feed-make")).toBeEnabled());
  });
});

describe("calendar addresses", () => {
  it("webcal: for the iPhone, and Google's subscribe link carries it encoded", () => {
    expect(webcalHref(LINK)).toBe("webcal://mehamakor.co.il/api/calendar/orders/abc_DEF-123.ics");
    expect(googleHref(LINK)).toBe(
      "https://calendar.google.com/calendar/r?cid=webcal%3A%2F%2Fmehamakor.co.il%2Fapi%2Fcalendar%2Forders%2Fabc_DEF-123.ics",
    );
  });
});
