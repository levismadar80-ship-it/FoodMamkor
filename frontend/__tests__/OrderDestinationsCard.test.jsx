/**
 * MEH-4432 — «לשלוח הזמנות גם למישהו נוסף» in Orders → «הגדרות».
 *
 * The matrix: tab closed (no request) · tab open × 0 / 1 / many addresses ·
 * form closed / open · each status (live, waiting, opted_out, failing) · a
 * WhatsApp add (the message to forward, on that number) · an email add, sent
 * and not sent · resend on a waiting row only · remove reloads · a failed
 * read · a refused add shows the server's sentence · a 429 · a resend with no
 * WhatsApp link and an email resend in the cooldown · removing the row just
 * added · a sample order on a live row only, sent and failed · tab open → closed → open reads once, coming back reads again ·
 * which orders: the choice shows only where orders split in two groups or more (MEH-4467). Rendered with the real
 * he.json, so a missing key is read.
 *
 * Discrimination: reading on mount → the closed-tab case sees a call; a
 * status taken from verified_at alone → the opted_out and failing rows read
 * «מאושר»; resend shown on every row → the live row has the button; the
 * forwarded message sent with no number → the share href has no 9725….
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "../messages/he.json";
import { orderGroups } from "@/lib/order-scope";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
import api from "@/lib/api";
import OrderDestinationsCard from "@/components/dashboard/orders/OrderDestinationsCard";
import { confirmAsked } from "./helpers/ask-first";
import { shown } from "./helpers/shown-text";

const D = he.dashboard.producer.orders.destinations;
const URL = "/producers/me/order-destinations";
let n = 0;
const row = (over = {}) => ({
  id: `00000000-0000-4000-8000-00000000000${n++}`,
  channel: "whatsapp",
  address: "972501234567",
  label: null,
  step: 1,
  pickup_location_id: null,
  verified_at: "2026-12-08T10:00:00Z",
  failures: 0,
  paused_at: null,
  pause_reason: null,
  created_at: "2026-12-08T09:00:00Z",
  ...over,
});

function renderIt(active = true, groups = undefined) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderDestinationsCard active={active} groups={groups} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  n = 0;
});

describe("OrderDestinationsCard", () => {
  it("reads nothing while «הגדרות» is closed", () => {
    renderIt(false);
    expect(api.get).not.toHaveBeenCalled();
    expect(screen.getByText(D.title)).toBeTruthy();
  });

  it("0 addresses: the empty line and the add button", async () => {
    api.get.mockResolvedValue({ data: [] });
    renderIt();
    expect(await screen.findByTestId("destinations-empty")).toBeTruthy();
    expect(api.get).toHaveBeenCalledWith(URL);
    expect(screen.getByTestId("destinations-open").textContent).toContain(D.open);
    expect(screen.queryByTestId("destinations-form")).toBeNull();
  });

  it("1 waiting address: its status and the resend button", async () => {
    api.get.mockResolvedValue({ data: [row({ verified_at: null, label: "דנה" })] });
    renderIt();
    const rows = await screen.findAllByTestId("destinations-row");
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("050-123-4567");
    expect(rows[0].textContent).toContain(D.status.waiting);
    const resend = within(rows[0]).getByTestId("destinations-resend");
    // A voice command says the words on the button, so its name starts with them.
    for (const button of [resend, ...within(rows[0]).queryAllByTestId("destinations-sample")]) {
      expect(button).toHaveAccessibleName(`${button.textContent}: דנה`);
    }
  });

  it("many addresses: each status, resend only where it waits", async () => {
    api.get.mockResolvedValue({
      data: [
        row(),
        row({ channel: "email", address: "a@b.co", verified_at: null }),
        row({ paused_at: "2026-12-08T11:00:00Z", pause_reason: "opted_out" }),
        row({ paused_at: "2026-12-08T11:00:00Z", pause_reason: "failures" }),
      ],
    });
    renderIt();
    const rows = await screen.findAllByTestId("destinations-row");
    expect(rows.map((r) => r.dataset.status)).toEqual(["live", "waiting", "opted_out", "failing"]);
    expect(rows[2].textContent).toContain(D.status.opted_out);
    expect(rows[3].textContent).toContain(D.failing_hint);
    expect(rows.map((r) => Boolean(within(r).queryByTestId("destinations-resend")))).toEqual([false, true, false, false]);
    expect(rows.map((r) => Boolean(within(r).queryByTestId("destinations-sample")))).toEqual([true, false, false, false]);
  });

  it("a sample order: sent says so, a failed send says so, on that row only", async () => {
    const live = row();
    api.get.mockResolvedValue({ data: [live, row({ address: "972509999999" })] });
    api.post.mockResolvedValueOnce({ data: { sent: true } }).mockResolvedValueOnce({ data: { sent: false } });
    renderIt();
    const [first, second] = await screen.findAllByTestId("destinations-row");
    fireEvent.click(within(first).getByTestId("destinations-sample"));
    await within(first).findByText(D.sample_sent);
    expect(api.post).toHaveBeenCalledWith(`${URL}/${live.id}/sample`);
    expect(within(second).queryByText(D.sample_sent)).toBeNull();
    fireEvent.click(within(second).getByTestId("destinations-sample"));
    await within(second).findByText(D.sample_failed);
  });

  // Found on the local build 09/12: a second sample within 10 minutes (429) read
  // the daily-limit line («אפשר לנסות שוב מחר») for a 10-minute wait.
  it("a second sample within the wait says to try again in a few minutes, not tomorrow", async () => {
    api.get.mockResolvedValue({ data: [row()] });
    api.post.mockRejectedValue({ response: { status: 429, headers: { "retry-after": "412" }, data: { detail: "Rate limit exceeded" } } });
    renderIt();
    const [first] = await screen.findAllByTestId("destinations-row");
    fireEvent.click(within(first).getByTestId("destinations-sample"));
    await within(first).findByText(D.sample_failed);
    expect(within(first).queryByText(D.too_many)).toBeNull();
  });

  // The business-wide cap (10 samples a day) waits hours: «tomorrow» stays right there.
  it("the daily sample cap still says to try again tomorrow", async () => {
    api.get.mockResolvedValue({ data: [row()] });
    api.post.mockRejectedValue({ response: { status: 429, headers: { "retry-after": "41000" }, data: { detail: "Rate limit exceeded" } } });
    renderIt();
    const [first] = await screen.findAllByTestId("destinations-row");
    fireEvent.click(within(first).getByTestId("destinations-sample"));
    await within(first).findByText(D.too_many);
    expect(within(first).queryByText(D.sample_failed)).toBeNull();
  });

  it("a WhatsApp add: the message to forward goes to that number, inside its row", async () => {
    const added = row({ verified_at: null });
    api.get.mockResolvedValueOnce({ data: [] }).mockResolvedValue({ data: [added] });
    api.post.mockResolvedValue({ data: { destination: added, verify_code: "123456", verify_link: "https://wa.me/972?text=x", email_sent: false } });
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    renderIt();
    fireEvent.click(await screen.findByTestId("destinations-open"));
    const form = screen.getByTestId("destinations-form");
    expect(form.textContent).toContain(D.form.duty);
    fireEvent.change(within(form).getByTestId("destinations-address"), { target: { value: "050-1234567" } });
    fireEvent.submit(form);
    const next = await screen.findByTestId("destinations-next-whatsapp");
    expect(screen.getByTestId("destinations-row").contains(next)).toBe(true);
    expect(api.post).toHaveBeenCalledWith(URL, { channel: "whatsapp", address: "050-1234567", label: null, orders_scope: "all" });
    fireEvent.click(screen.getByTestId("destinations-share-whatsapp"));
    expect(open.mock.calls[0][0]).toContain("972501234567");
    const message = decodeURIComponent(open.mock.calls[0][0]);
    expect(message).toContain("https://wa.me/972?text=x");
    // What is kept is said before the person confirms, not after (MEH-4467).
    expect(message).toMatch(/מהמקור שומרת את המספר שלכם.*https:\/\/\S+\/privacy$/s);
    open.mockRestore();
  });

  it("keeps a confirmed WhatsApp addition and its next step when the list refresh fails", async () => {
    const added = row({ verified_at: null });
    api.get.mockResolvedValueOnce({ data: [] }).mockRejectedValueOnce(new Error("synthetic refresh failure")).mockResolvedValueOnce({ data: [added] });
    api.post.mockResolvedValueOnce({ data: { destination: added, verify_code: "123456", verify_link: "https://example.invalid/verify", email_sent: false } });
    renderIt();
    fireEvent.click(await screen.findByTestId("destinations-open"));
    await screen.findByTestId("destinations-empty");
    const form = screen.getByTestId("destinations-form");
    fireEvent.change(within(form).getByTestId("destinations-address"), { target: { value: "050-1234567" } });
    fireEvent.submit(form);
    await screen.findByText(he.registration.list.load_error);
    const destination = screen.getByTestId("destinations-row");
    expect(within(destination).getByTestId("destinations-next-whatsapp")).toBeTruthy();
    expect(screen.queryByTestId("destinations-empty")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: he.error.retry }));
    await waitFor(() => expect(screen.queryByText(he.registration.list.load_error)).toBeNull());
    expect(screen.getAllByTestId("destinations-row")).toHaveLength(1);
    expect(screen.getByTestId("destinations-next-whatsapp")).toBeTruthy();
    expect(api.get).toHaveBeenCalledTimes(3);
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it("ignores a stale list read started before the successful add", async () => {
    const added = row({ verified_at: null });
    let finishFirstRead;
    api.get.mockImplementationOnce(() => new Promise((resolve) => { finishFirstRead = resolve; }))
      .mockResolvedValueOnce({ data: [added] });
    api.post.mockResolvedValueOnce({ data: { destination: added, verify_link: "https://example.invalid/verify" } });
    renderIt();
    fireEvent.click(await screen.findByTestId("destinations-open"));
    const form = screen.getByTestId("destinations-form");
    fireEvent.change(within(form).getByTestId("destinations-address"), { target: { value: "050-1234567" } });
    fireEvent.submit(form);
    await screen.findByTestId("destinations-next-whatsapp");
    expect(api.get).toHaveBeenCalledTimes(2);
    await act(async () => { finishFirstRead({ data: [] }); });
    expect(screen.getAllByTestId("destinations-row")).toHaveLength(1);
    expect(screen.getByTestId("destinations-next-whatsapp")).toBeTruthy();
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  // MEH-4467 (Sapir 26/12): a branch was sent every branch's orders, and a
  // courier the pickup ones too, because the form had nowhere to choose.
  const NORTH = { id: "00000000-0000-4000-8000-0000000000a1", label: "צפון", city: "חיפה" };
  const SOUTH = { id: "00000000-0000-4000-8000-0000000000a2", label: null, city: "באר שבע" };
  const S = he.dashboard.producer.orders.scope;
  const ALL = he.home.order_again.all;
  const only = (place) => S.one_point.replace("{place}", place);
  // As the API sends a window: its point is `location_id`, null for the shared week.
  const PICKUP = { fulfilment: "pickup", location_id: null };
  const groups = (points, ...windows) => orderGroups({ points, windows });

  it("2 pickup points: a branch can be added for its own orders", async () => {
    const added = row({ verified_at: null, orders_scope: "point", pickup_location_id: NORTH.id });
    api.get.mockResolvedValueOnce({ data: [row()] }).mockResolvedValue({ data: [added, row()] });
    api.post.mockResolvedValue({ data: { destination: added, verify_link: "https://wa.me/972?text=x" } });
    renderIt(true, groups([NORTH, SOUTH]));
    expect((await screen.findByTestId("destinations-which")).value).toBe("all");
    fireEvent.click(screen.getByTestId("destinations-open"));
    const form = screen.getByTestId("destinations-form");
    const which = within(form).getByLabelText(S.label);
    expect([...which.options].map((o) => o.textContent)).toEqual([ALL, only("צפון, חיפה"), only("באר שבע")]);
    fireEvent.change(which, { target: { value: NORTH.id } });
    fireEvent.change(within(form).getByTestId("destinations-address"), { target: { value: "050-1234567" } });
    fireEvent.submit(form);
    await waitFor(() => expect(screen.getAllByTestId("destinations-which").map((p) => p.value)).toEqual([NORTH.id, "all"]));
    expect(api.post).toHaveBeenCalledWith(URL, { channel: "whatsapp", address: "050-1234567", label: null, orders_scope: "point", pickup_location_id: NORTH.id });
  });

  // One point: a week with no point is that point's week (order_places.expand_to_points).
  it.each([["the shared week", PICKUP], ["its own hours", { ...PICKUP, location_id: NORTH.id }]])("1 pickup point with %s: nothing to choose", async (_name, week) => {
    api.get.mockResolvedValue({ data: [row()] });
    renderIt(true, groups([NORTH], week));
    await screen.findByTestId("destinations-row");
    expect(screen.queryByTestId("destinations-which")).toBeNull();
    fireEvent.click(screen.getByTestId("destinations-open"));
    expect(within(screen.getByTestId("destinations-form")).queryByLabelText(S.label)).toBeNull();
  });

  it("1 pickup point plus deliveries: the point or the deliveries", async () => {
    api.get.mockResolvedValue({ data: [row()] });
    renderIt(true, groups([NORTH], PICKUP, { fulfilment: "delivery", location_id: null }));
    const which = await screen.findByTestId("destinations-which");
    expect([...which.options].map((o) => o.textContent)).toEqual([ALL, only("צפון, חיפה"), S.deliveries]);
  });

  it("pickup at her address plus deliveries: a courier row changes to deliveries only", async () => {
    const saved = row();
    api.get.mockResolvedValue({ data: [saved] });
    api.patch.mockResolvedValue({ data: { ...saved, orders_scope: "deliveries" } });
    renderIt(true, groups([], PICKUP, { fulfilment: "delivery" }));
    const which = await screen.findByTestId("destinations-which");
    expect([...which.options].map((o) => o.textContent)).toEqual([ALL, S.deliveries]);
    fireEvent.change(which, { target: { value: "deliveries" } });
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith(`${URL}/${saved.id}`, { orders_scope: "deliveries" }));
    expect(await screen.findByTestId("destinations-which-saved")).toBeTruthy();
    expect(which.value).toBe("deliveries");
  });

  it("a refused change goes back to what is saved, and says so", async () => {
    api.get.mockResolvedValue({ data: [row()] });
    api.patch.mockRejectedValue({ response: { status: 500 } });
    renderIt(true, groups([NORTH, SOUTH]));
    const which = await screen.findByTestId("destinations-which");
    fireEvent.change(which, { target: { value: SOUTH.id } });
    await waitFor(() => expect(which.value).toBe("all"));
    expect(within(screen.getByTestId("destinations-row")).getByRole("alert")).toBeInTheDocument();
  });

  // MEH-4467: the server could hold a copy back as a backup; no screen offered it.
  it("a backup can be added, and the hours come from the server", async () => {
    const added = row({ verified_at: null, step: 2 });
    api.get.mockResolvedValueOnce({ data: [] }).mockResolvedValue({ data: [added] });
    api.post.mockResolvedValue({ data: { destination: added, verify_link: "https://wa.me/972?text=x" } });
    renderIt();
    fireEvent.click(await screen.findByTestId("destinations-open"));
    const form = screen.getByTestId("destinations-form");
    const when = within(form).getByLabelText(D.when.label);
    expect(when.value).toBe("1");
    expect([...when.options].map((o) => o.textContent)).toEqual([D.when.now, "רק אם לא עניתם תוך 4 שעות"]);
    expect(form.textContent).not.toContain(D.when.backup_hint);
    fireEvent.change(when, { target: { value: "2" } });
    expect(form.textContent).toContain(D.when.backup_hint);
    fireEvent.change(within(form).getByTestId("destinations-address"), { target: { value: "050-1234567" } });
    fireEvent.submit(form);
    await waitFor(() => expect(screen.getByTestId("destinations-when").value).toBe("2"));
    expect(api.post).toHaveBeenCalledWith(URL, { channel: "whatsapp", address: "050-1234567", label: null, orders_scope: "all", step: 2 });
  });

  it("a row turns into a backup: only the timing is sent, and its state says so", async () => {
    const saved = row({ orders_scope: "deliveries" });
    api.get.mockResolvedValueOnce({ data: [saved, row()] }).mockResolvedValue({ data: [row(), { ...saved, step: 2 }] });
    api.patch.mockResolvedValue({ data: { ...saved, step: 2 } });
    renderIt();
    const [first] = await screen.findAllByTestId("destinations-row");
    expect(first.textContent).toContain(D.status.live);
    fireEvent.change(within(first).getByTestId("destinations-when"), { target: { value: "2" } });
    await waitFor(() => expect(first.textContent).toContain(D.status.backup));
    expect(api.patch).toHaveBeenCalledWith(`${URL}/${saved.id}`, { step: 2 });
    expect(within(first).getByTestId("destinations-when-saved")).toBeTruthy();
    expect(within(first).queryByTestId("destinations-which-saved")).toBeNull();
  });

  it("a refused change of the timing goes back; an address that asked to stop has none", async () => {
    api.get.mockResolvedValue({ data: [row(), row({ paused_at: "2026-12-08T11:00:00Z", pause_reason: "opted_out" })] });
    api.patch.mockRejectedValue({ response: { status: 500 } });
    renderIt();
    const [first, stopped] = await screen.findAllByTestId("destinations-row");
    expect(within(stopped).queryByTestId("destinations-when")).toBeNull();
    const when = within(first).getByTestId("destinations-when");
    fireEvent.change(when, { target: { value: "2" } });
    await waitFor(() => expect(when.value).toBe("1"));
    expect(within(first).getByRole("alert")).toBeInTheDocument();
  });

  it.each([
    ["1 pickup point", groups([NORTH])],
    ["her address only", groups([], PICKUP)],
    ["deliveries only", groups([], { fulfilment: "delivery" })],
  ])("%s: nothing to choose, and the rows stay as they were", async (_, one) => {
    api.get.mockResolvedValue({ data: [row()] });
    renderIt(true, one);
    await screen.findByTestId("destinations-row");
    fireEvent.click(screen.getByTestId("destinations-open"));
    expect(screen.queryByTestId("destinations-point")).toBeNull();
    expect(screen.queryByTestId("destinations-which")).toBeNull();
  });

  it.each([
    [true, "email_after"],
    [false, "email_not_sent"],
  ])("an email add (sent=%s)", async (sent, key) => {
    const added = row({ channel: "email", address: "a@b.co", verified_at: null });
    api.get.mockResolvedValueOnce({ data: [] }).mockResolvedValue({ data: [added] });
    api.post.mockResolvedValue({ data: { destination: added, email_sent: sent } });
    renderIt();
    fireEvent.click(await screen.findByTestId("destinations-open"));
    const form = screen.getByTestId("destinations-form");
    fireEvent.click(within(form).getByRole("radio", { name: he.dashboard.producer.orders.customer_messages.channels.email }));
    fireEvent.change(within(form).getByTestId("destinations-address"), { target: { value: "a@b.co" } });
    fireEvent.submit(form);
    const next = await screen.findByTestId("destinations-next-email");
    expect(next.textContent).toBe(D[key].replace("{address}", "a@b.co"));
  });

  it("removing the row just added takes its next step with it", async () => {
    const added = row({ verified_at: null });
    api.get.mockResolvedValueOnce({ data: [] }).mockResolvedValueOnce({ data: [added] }).mockResolvedValue({ data: [] });
    api.post.mockResolvedValue({ data: { destination: added, verify_code: "1", verify_link: "https://wa.me/972?text=x" } });
    api.delete.mockResolvedValue({});
    renderIt();
    fireEvent.click(await screen.findByTestId("destinations-open"));
    const form = screen.getByTestId("destinations-form");
    fireEvent.change(within(form).getByTestId("destinations-address"), { target: { value: "050-1234567" } });
    fireEvent.submit(form);
    await screen.findByTestId("destinations-next-whatsapp");
    fireEvent.click(screen.getByTestId("destinations-remove"));
    confirmAsked(api.delete);
    expect(await screen.findByTestId("destinations-empty")).toBeTruthy();
    expect(screen.queryByTestId("destinations-next-whatsapp")).toBeNull();
  });

  it("a resend replaces the next step: WhatsApp with no link says so", async () => {
    const waiting = row({ verified_at: null });
    api.get.mockResolvedValue({ data: [waiting] });
    api.post.mockResolvedValue({ data: { destination: waiting, verify_code: null, verify_link: null } });
    renderIt();
    fireEvent.click(await screen.findByTestId("destinations-resend"));
    expect((await screen.findByTestId("destinations-next-nolink")).textContent).toBe(shown(D.wa_no_link));
    expect(api.post).toHaveBeenCalledWith(`${URL}/${waiting.id}/send-code`);
    expect(screen.queryByTestId("destinations-next-email")).toBeNull();
  });

  it("an email resend in the cooldown: the not-sent line", async () => {
    const waiting = row({ channel: "email", address: "a@b.co", verified_at: null });
    api.get.mockResolvedValue({ data: [waiting] });
    api.post.mockResolvedValue({ data: { destination: waiting, email_sent: false } });
    renderIt();
    const resend = await screen.findByTestId("destinations-resend");
    expect(resend.textContent).toBe(D.resend_email);
    fireEvent.click(resend);
    expect((await screen.findByTestId("destinations-next-email")).textContent).toBe(D.email_not_sent);
  });

  it("a daily cap (429) gets its own sentence", async () => {
    api.get.mockResolvedValue({ data: [row({ verified_at: null })] });
    api.post.mockRejectedValue({ response: { status: 429, data: { detail: "Rate limit exceeded" } } });
    renderIt();
    fireEvent.click(await screen.findByTestId("destinations-resend"));
    expect(await screen.findByText(D.too_many)).toBeTruthy();
  });

  it("opening «הגדרות» reads once, and again when the owner comes back", async () => {
    api.get.mockResolvedValue({ data: [] });
    const view = renderIt(false);
    const rerender = (active) => view.rerender(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem"><OrderDestinationsCard active={active} /></NextIntlClientProvider>,
    );
    rerender(true);
    await screen.findByTestId("destinations-empty");
    rerender(false);
    rerender(true);
    expect(api.get).toHaveBeenCalledTimes(1);
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
  });

  it("many rows with the form open: rows stay, cancel closes it", async () => {
    api.get.mockResolvedValue({ data: [row({ label: "דנה" }), row({ verified_at: null })] });
    renderIt();
    fireEvent.click(await screen.findByTestId("destinations-open"));
    expect(screen.getAllByTestId("destinations-row")).toHaveLength(2);
    expect(screen.getByTestId("destinations-form")).toBeTruthy();
    expect(screen.getAllByTestId("destinations-row")[0].textContent).toContain("דנה");
    expect(screen.getAllByTestId("destinations-remove")[0]).toHaveAccessibleName(D.remove_aria.replace("{who}", "דנה"));
    fireEvent.click(screen.getByRole("button", { name: he.dashboard.producer.orders.staff_leave_cancel }));
    expect(screen.queryByTestId("destinations-form")).toBeNull();
  });

  it("remove reloads the list", async () => {
    api.get.mockResolvedValueOnce({ data: [row()] }).mockResolvedValueOnce({ data: [] });
    api.delete.mockResolvedValue({});
    renderIt();
    fireEvent.click(await screen.findByTestId("destinations-remove"));
    confirmAsked(api.delete);
    expect(await screen.findByTestId("destinations-empty")).toBeTruthy();
    expect(api.get).toHaveBeenCalledTimes(2);
  });

  it("a failed read says so", async () => {
    api.get.mockRejectedValue(new Error("down"));
    renderIt();
    expect(await screen.findByText(he.registration.list.load_error)).toBeTruthy();
  });

  it("a refused add shows the server's sentence and keeps the form", async () => {
    api.get.mockResolvedValue({ data: [] });
    const detail = { code: "order_destination_duplicate", message: "x" };
    api.post.mockRejectedValue({ response: { status: 409, data: { detail } } });
    renderIt();
    fireEvent.click(await screen.findByTestId("destinations-open"));
    const form = screen.getByTestId("destinations-form");
    fireEvent.change(within(form).getByTestId("destinations-address"), { target: { value: "050-1234567" } });
    fireEvent.submit(form);
    await waitFor(() => expect(form.textContent).toContain(he.error.api.order_destination_duplicate));
  });
});
