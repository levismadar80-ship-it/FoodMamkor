// MEH-4022: the admin turns site orders on for a business, with the owner's
// consent ticked on every save (Irit Avivi, 29/11).
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import AdminOrdersOnBehalfPanel from "@/components/admin/AdminOrdersOnBehalfPanel";
import { pickupRange, weekWithPickup } from "@/lib/orders-on-behalf";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), put: vi.fn() } }));

const copy = he.admin.producers.orders_on_behalf;
const PATH = "/admin/producers/p-9/orders-on-behalf";
const mount = () =>
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <AdminOrdersOnBehalfPanel producerId="p-9" />
    </NextIntlClientProvider>,
  );

const delivery = { weekday: 5, start_time: "08:00:00", end_time: "12:00:00", fulfilment: "delivery" };
// The GET's real shape (GetOrdersOnBehalf… in lib/generated/api.zod.js).
const state = (over = {}) => ({
  enabled: false, has_business_id_number: true, windows: [delivery],
  priced_products: 15, unpriced_products: 5, open_products: 15, ...over,
});

const pick = (days) => days.forEach((d) => fireEvent.click(screen.getByTestId(`orders-on-behalf-day-${d}`)));

describe("AdminOrdersOnBehalfPanel", () => {
  beforeEach(() => { api.get.mockReset(); api.put.mockReset(); });

  it("turns orders on: Sun–Thu pickup, delivery kept, priced products opened, consent sent", async () => {
    api.get.mockResolvedValueOnce({ data: state() });
    api.put.mockResolvedValueOnce({ data: state({ enabled: true }) });
    mount();
    expect(await screen.findByTestId("orders-on-behalf-status")).toHaveTextContent(copy.status_off);
    expect(api.get).toHaveBeenCalledWith(PATH);
    pick([0, 1, 2, 3, 4]);
    fireEvent.click(screen.getByTestId("orders-on-behalf-consent"));
    fireEvent.click(screen.getByTestId("orders-on-behalf-on"));
    await waitFor(() => expect(screen.getByTestId("orders-on-behalf-status")).toHaveTextContent(copy.status_on));
    const pickup = [0, 1, 2, 3, 4].map((weekday) => ({ weekday, start_time: "09:00", end_time: "20:00", fulfilment: "pickup" }));
    expect(api.put).toHaveBeenCalledWith(PATH, {
      enabled: true, owner_consent: true, open_priced_products: true,
      week: { windows: [{ ...delivery, start_time: "08:00", end_time: "12:00" }, ...pickup] },
    });
    expect(screen.getByTestId("orders-on-behalf-message")).toHaveTextContent(he.admin.producers.alcohol.saved);
  });

  it("without the consent box nothing is sent and the box says why", async () => {
    api.get.mockResolvedValueOnce({ data: state() });
    mount();
    await screen.findByTestId("orders-on-behalf-status");
    pick([0]);
    fireEvent.click(screen.getByTestId("orders-on-behalf-on"));
    expect(await screen.findByText(copy.consent_required)).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
  });

  it("no number saved: the owner's number field shows and its value is sent", async () => {
    api.get.mockResolvedValueOnce({ data: state({ has_business_id_number: false }) });
    api.put.mockResolvedValueOnce({ data: state({ enabled: true }) });
    mount();
    const field = await screen.findByTestId("orders-on-behalf-business-id");
    expect(screen.getByLabelText(he.dashboard.producer.orders.settings.business_id)).toBe(field);
    fireEvent.change(field, { target: { value: " 51-234567-8 " } });
    pick([0]);
    fireEvent.click(screen.getByTestId("orders-on-behalf-consent"));
    fireEvent.click(screen.getByTestId("orders-on-behalf-on"));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(api.put.mock.calls[0][1].business_id_number).toBe("51-234567-8");
  });

  it("a number already saved: no field, and no number is sent", async () => {
    api.get.mockResolvedValueOnce({ data: state() });
    api.put.mockResolvedValueOnce({ data: state({ enabled: true }) });
    mount();
    await screen.findByTestId("orders-on-behalf-status");
    expect(screen.queryByTestId("orders-on-behalf-business-id")).toBeNull();
    pick([0]);
    fireEvent.click(screen.getByTestId("orders-on-behalf-consent"));
    fireEvent.click(screen.getByTestId("orders-on-behalf-on"));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(api.put.mock.calls[0][1]).not.toHaveProperty("business_id_number");
  });

  it("no day chosen: the turn-on button is disabled", async () => {
    api.get.mockResolvedValueOnce({ data: state() });
    mount();
    expect(await screen.findByTestId("orders-on-behalf-on")).toBeDisabled();
  });

  it("when on: turning off sends no week, and the server's refusal is shown", async () => {
    api.get.mockResolvedValueOnce({ data: state({ enabled: true, windows: [{ ...delivery, weekday: 1, fulfilment: "pickup" }] }) });
    api.put.mockRejectedValueOnce({ response: { data: { detail: "בית העסק לא נמצא" } } });
    mount();
    fireEvent.click(await screen.findByTestId("orders-on-behalf-consent"));
    fireEvent.click(screen.getByTestId("orders-on-behalf-off"));
    await waitFor(() => expect(screen.getByTestId("orders-on-behalf-message")).toHaveTextContent("בית העסק לא נמצא"));
    expect(api.put).toHaveBeenCalledWith(PATH, { enabled: false, owner_consent: true });
    expect(screen.getByTestId("orders-on-behalf-on")).toHaveTextContent(copy.save_changes);
  });

  it("already on, nothing edited: save sends no week and does not re-open products", async () => {
    const split = [
      { weekday: 1, start_time: "09:00:00", end_time: "12:00:00", fulfilment: "pickup" },
      { weekday: 1, start_time: "16:00:00", end_time: "19:00:00", fulfilment: "pickup" },
    ];
    api.get.mockResolvedValueOnce({ data: state({ enabled: true, windows: split }) });
    api.put.mockResolvedValueOnce({ data: state({ enabled: true, windows: split }) });
    mount();
    fireEvent.click(await screen.findByTestId("orders-on-behalf-consent"));
    fireEvent.click(screen.getByTestId("orders-on-behalf-on"));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(api.put).toHaveBeenCalledWith(PATH, { enabled: true, owner_consent: true, open_priced_products: false });
  });

  it("product lines: 0 priced hides the box; 0 unpriced hides the note; many shows both counts", async () => {
    api.get.mockResolvedValueOnce({ data: state({ priced_products: 0, unpriced_products: 0 }) });
    const { unmount } = mount();
    await screen.findByTestId("orders-on-behalf-status");
    expect(screen.queryByTestId("orders-on-behalf-open-priced")).toBeNull();
    expect(screen.queryByTestId("orders-on-behalf-unpriced")).toBeNull();
    unmount();
    api.get.mockResolvedValueOnce({ data: state({ priced_products: 1, unpriced_products: 5 }) });
    mount();
    expect(await screen.findByText(copy.open_priced.replace("{count}", "1"))).toBeInTheDocument();
    expect(screen.getByTestId("orders-on-behalf-unpriced")).toHaveTextContent(copy.unpriced_note.replace("{count}", "5"));
  });

  it("renders nothing while site ordering is off (404)", async () => {
    api.get.mockRejectedValueOnce({ response: { status: 404 } });
    const { container } = mount();
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });
});

describe("orders-on-behalf helpers", () => {
  it("pickupRange: no pickup → no days and the default hours; saved pickup → its days and hours", () => {
    expect(pickupRange([delivery])).toEqual({ days: [], from: "09:00", to: "20:00" });
    const saved = [3, 1].map((weekday) => ({ weekday, start_time: "10:00:00", end_time: "18:30:00", fulfilment: "pickup" }));
    expect(pickupRange(saved)).toEqual({ days: [1, 3], from: "10:00", to: "18:30" });
  });

  it("weekWithPickup replaces only the pickup windows", () => {
    const old = [delivery, { weekday: 2, start_time: "07:00", end_time: "08:00", fulfilment: "pickup" }];
    const week = weekWithPickup(old, { days: [4], from: "09:00", to: "20:00" });
    expect(week).toEqual([
      { ...delivery, start_time: "08:00", end_time: "12:00" },
      { weekday: 4, start_time: "09:00", end_time: "20:00", fulfilment: "pickup" },
    ]);
  });
});
