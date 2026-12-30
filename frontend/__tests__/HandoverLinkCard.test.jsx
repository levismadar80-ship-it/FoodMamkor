/**
 * MEH-4232 — the owner's card for the link to one list.
 *
 * States: no link (one button) / just made (the link, WhatsApp, copy) / a live
 * link not shown (make a new one, stop it) / stopped (back to one button) / a
 * failed read (she can still make one). Rendered with the real he.json.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
vi.mock("@/lib/clipboard", () => ({ copyText: vi.fn() }));
import api from "@/lib/api";
import { copyText } from "@/lib/clipboard";
import { showToast } from "@/lib/toast";
import HandoverLinkCard from "@/components/dashboard/orders/HandoverLinkCard";
import { dayPlace } from "@/lib/order-day";
import { handoverListOf } from "@/lib/order-handover";
import { confirmAsked } from "./helpers/ask-first";

const LINK = "https://mehamakor.co.il/he/order/handover#t=abc_DEF-123";
const UNTIL = "2026-12-05T10:00:00Z";
const PICKUP = { day: "2026-12-04", fulfilment: "pickup", place: "נקודה א" };

const show = (list = PICKUP) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <HandoverLinkCard list={list} />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  for (const verb of ["get", "post", "delete"]) vi.mocked(api[verb]).mockReset();
  vi.mocked(api.post).mockResolvedValue({ data: { url: LINK, expires_at: UNTIL } });
  vi.mocked(api.delete).mockResolvedValue({ data: null });
});

describe("HandoverLinkCard", () => {
  it("stands from the start, with a place for the button until the answer", async () => {
    const { promise, resolve } = Promise.withResolvers();
    vi.mocked(api.get).mockReturnValue(promise);
    show();
    expect(screen.getByTestId("handover-link")).toContainElement(screen.getByTestId("handover-link-wait"));
    expect(screen.queryByTestId("handover-link-make")).toBeNull();
    resolve({ data: { active: false, expires_at: null } });
    expect(await screen.findByTestId("handover-link-make")).toBeInTheDocument();
    expect(screen.queryByTestId("handover-link-wait")).toBeNull();
  });

  it("no link: one button; once made, the link with WhatsApp and copy", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { active: false, expires_at: null } });
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    show();
    fireEvent.click(await screen.findByTestId("handover-link-make"));
    const url = await screen.findByTestId("handover-link-url");
    expect(url).toHaveTextContent(LINK);
    expect(url).toHaveAttribute("data-clarity-mask", "true");
    expect(api.post).toHaveBeenCalledWith("/producers/me/orders/handover-link", PICKUP);
    expect(screen.getByTestId("handover-link-active")).toHaveTextContent("12:00");
    fireEvent.click(screen.getByTestId("handover-link-whatsapp"));
    const sent = decodeURIComponent(String(open.mock.calls[0][0]));
    expect(sent).toContain(LINK);
    expect(sent).toContain("רשימת ההזמנות לאיסוף");
    open.mockRestore();
  });

  it("a live link is not shown again: replace it or stop it", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { active: true, expires_at: UNTIL } });
    show();
    expect(await screen.findByTestId("handover-link-active")).toHaveTextContent("הקודם מפסיק לעבוד");
    expect(screen.queryByTestId("handover-link-url")).toBeNull();
    expect(screen.getByTestId("handover-link-remake")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("handover-link-stop"));
    confirmAsked(api.delete);
    expect(await screen.findByTestId("handover-link-make")).toBeInTheDocument();
    expect(api.delete).toHaveBeenCalledWith("/producers/me/orders/handover-link", { params: PICKUP });
  });

  it("after make and after stop the focus stays on the card; a failed copy says what to do", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { active: false, expires_at: null } });
    vi.mocked(copyText).mockResolvedValue(false);
    const failed = vi.spyOn(showToast, "error").mockImplementation(() => "");
    show();
    fireEvent.click(await screen.findByTestId("handover-link-make"));
    await waitFor(() => expect(screen.getByTestId("handover-link")).toHaveFocus());
    fireEvent.click(screen.getByTestId("handover-link-copy"));
    await waitFor(() => expect(failed).toHaveBeenCalledWith(he.dashboard.producer.share_message.copy_failed));
    screen.getByTestId("handover-link-stop").focus();
    fireEvent.click(screen.getByTestId("handover-link-stop"));
    confirmAsked();
    await waitFor(() => expect(screen.getByTestId("handover-link")).toHaveFocus());
    failed.mockRestore();
  });

  it("a failed read still lets her make a link", async () => {
    vi.mocked(api.get).mockRejectedValue(new Error("down"));
    show({ ...PICKUP, fulfilment: "delivery" });
    expect(await screen.findByTestId("handover-link-make")).toBeEnabled();
    expect(screen.getByTestId("handover-link")).toHaveTextContent(he.dashboard.producer.orders.day.handover.title_delivery);
  });
});

describe("handoverListOf", () => {
  const of = (query) => handoverListOf("2026-12-04", dayPlace(new URLSearchParams(query)));
  it.each([
    ["point=א", { fulfilment: "pickup", place: "א" }],
    ["zone=צפון", { fulfilment: "delivery", place: "צפון" }],
    ["scope=pickup-unlabelled", { fulfilment: "pickup", place: "" }],
    ["scope=delivery-unlabelled", { fulfilment: "delivery", place: "" }],
  ])("%s", (query, want) => expect(of(query)).toEqual({ day: "2026-12-04", ...want }));
  it("the whole day is not one list", () => expect(of("")).toBeNull());
});
