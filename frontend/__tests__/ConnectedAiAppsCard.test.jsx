/**
 * MEH-2109 — «עוזרי AI מחוברים» on /settings → security.
 * Cells: 0 / 1 / many rows × confirm closed / open; disconnect removes the row
 * and says so; a 404 (already gone) does the same; a failed delete keeps the
 * row with an error; a broken payload shows the load error, not an empty list.
 * Copy is read from he.json (approved word for word by Sapir, 08/12/2026).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, fireEvent, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";
import he from "../messages/he.json";
import { renderHe } from "./helpers/render-with-he";
import { uuidFor } from "./helpers/contract-row";
import ConnectedAiAppsCard from "@/components/ConnectedAiAppsCard";

const api = vi.hoisted(() => ({ get: vi.fn(), delete: vi.fn(), patch: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: api }));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: { id: 7 }, loading: false }),
}));

const C = he.settings.security.connected_apps;
const tpl = (s, vars) => s.replace(/\{(\w+)\}/g, (_, k) => vars[k]);

function row(name, extra = {}) {
  return {
    id: uuidFor(name),
    app_name: name,
    audience: "customer",
    business_name: null,
    created_at: "2026-12-01T10:00:00Z",
    last_used_at: "2026-12-07T09:00:00Z",
    ...extra,
  };
}

function renderCard() {
  return renderHe(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <ConnectedAiAppsCard />
    </SWRConfig>,
  );
}

beforeEach(() => {
  api.get.mockReset();
  api.delete.mockReset();
  api.patch.mockReset();
});

describe("ConnectedAiAppsCard", () => {
  it("0 rows: the empty line and the link to /mcp", async () => {
    api.get.mockResolvedValue({ data: [] });
    renderCard();
    expect(await screen.findByText(C.empty, { exact: false })).toBeTruthy();
    const link = screen.getByRole("link", { name: C.empty_link });
    expect(link.getAttribute("href")).toMatch(/\/mcp$/);
    expect(screen.queryAllByTestId("connected-app-row")).toHaveLength(0);
  });

  it("1 customer row, never used: no scope line of its own, «עוד לא היה בשימוש»", async () => {
    api.get.mockResolvedValue({ data: [row("Claude", { last_used_at: null })] });
    renderCard();
    const r = await screen.findByTestId("connected-app-row");
    expect(within(r).getByText("Claude")).toBeTruthy();
    // what a customer connection can do is said once, in the body, not on the row
    expect(r.textContent).not.toContain("לחפש, להזמין");
    expect(screen.getByText(C.body)).toBeTruthy();
    expect(r.textContent).toContain(C.never_used);
    expect(r.textContent).toContain(tpl(C.connected_on, { date: "01.12.2026" }));
    expect(screen.queryByText(C.empty, { exact: false })).toBeNull();
  });

  it("many rows: an owner row names her business and its last use", async () => {
    api.get.mockResolvedValue({
      data: [row("ChatGPT"), row("Claude", { audience: "owner", business_name: "משק השקד" })],
    });
    renderCard();
    const rows = await screen.findAllByTestId("connected-app-row");
    expect(rows).toHaveLength(2);
    expect(rows[1].textContent).toContain(tpl(C.scope_owner, { business: "משק השקד" }));
    expect(rows[0].textContent).toContain(tpl(C.last_used, { date: "07.12.2026" }));
  });

  it("an admin row says it is the admin account; a customer row has no scope line", async () => {
    api.get.mockResolvedValue({ data: [row("Claude", { audience: "admin" }), row("ChatGPT")] });
    renderCard();
    const rows = await screen.findAllByTestId("connected-app-row");
    expect(rows[0].textContent).toContain(C.scope_admin);
    expect(rows[1].textContent).not.toContain(C.scope_admin);
  });

  it("opens the confirm, cancel closes it without a request", async () => {
    api.get.mockResolvedValue({ data: [row("Claude"), row("ChatGPT")] });
    renderCard();
    const [first] = await screen.findAllByTestId("connected-app-row");
    fireEvent.click(within(first).getByRole("button", { name: C.disconnect }));
    expect(within(first).getByText(tpl(C.confirm_prompt, { app: "Claude" }))).toBeTruthy();
    fireEvent.click(within(first).getByRole("button", { name: he.settings.security.common.cancel }));
    expect(within(first).queryByText(tpl(C.confirm_prompt, { app: "Claude" }))).toBeNull();
    expect(api.delete).not.toHaveBeenCalled();
  });

  it("disconnect deletes that row only and says «{app} נותק»", async () => {
    api.get.mockResolvedValue({ data: [row("Claude"), row("ChatGPT")] });
    api.delete.mockResolvedValue({ status: 204 });
    renderCard();
    const [first] = await screen.findAllByTestId("connected-app-row");
    fireEvent.click(within(first).getByRole("button", { name: C.disconnect }));
    fireEvent.click(within(first).getByRole("button", { name: C.confirm_submit }));
    expect(await screen.findByText(tpl(C.disconnected, { app: "Claude" }))).toBeTruthy();
    expect(api.delete).toHaveBeenCalledWith(`/oauth/connections/${uuidFor("Claude")}`);
    const left = screen.getAllByTestId("connected-app-row");
    expect(left).toHaveLength(1);
    expect(left[0].textContent).toContain("ChatGPT");
  });

  it("a 404 (already disconnected elsewhere) removes the row too", async () => {
    api.get.mockResolvedValue({ data: [row("Claude")] });
    api.delete.mockRejectedValue({ response: { status: 404 } });
    renderCard();
    const r = await screen.findByTestId("connected-app-row");
    fireEvent.click(within(r).getByRole("button", { name: C.disconnect }));
    fireEvent.click(within(r).getByRole("button", { name: C.confirm_submit }));
    await waitFor(() => expect(screen.queryAllByTestId("connected-app-row")).toHaveLength(0));
    expect(screen.getByText(C.empty, { exact: false })).toBeTruthy();
  });

  it("a failed delete keeps the row and shows the retry error", async () => {
    api.get.mockResolvedValue({ data: [row("Claude")] });
    api.delete.mockRejectedValue({ response: { status: 500 } });
    renderCard();
    const r = await screen.findByTestId("connected-app-row");
    fireEvent.click(within(r).getByRole("button", { name: C.disconnect }));
    fireEvent.click(within(r).getByRole("button", { name: C.confirm_submit }));
    expect(await within(r).findByText(he.settings.security.common.error_retry)).toBeTruthy();
    expect(screen.getAllByTestId("connected-app-row")).toHaveLength(1);
  });

  it("customer details: only an owner row has the switch, and it moves after the save", async () => {
    api.get.mockResolvedValue({
      data: [row("ChatGPT"), row("Claude", { audience: "owner", business_name: "משק השקד", customer_details: false })],
    });
    api.patch.mockResolvedValue({ status: 204 });
    renderCard();
    const rows = await screen.findAllByTestId("connected-app-row");
    expect(within(rows[0]).queryByRole("switch")).toBeNull();
    const sw = within(rows[1]).getByRole("switch", { name: C.customer_details });
    expect(sw).toHaveAttribute("aria-checked", "false");
    expect(rows[1].textContent).toContain(tpl(C.customer_details_hint, { app: "Claude" }));
    expect(rows[1].textContent).toContain(tpl(C.customer_details_after_off, { app: "Claude" }));
    fireEvent.click(sw);
    await waitFor(() => expect(sw).toHaveAttribute("aria-checked", "true"));
    expect(api.patch).toHaveBeenCalledWith(`/oauth/connections/${uuidFor("Claude")}`, { customer_details: true });
    fireEvent.click(sw);
    await waitFor(() => expect(sw).toHaveAttribute("aria-checked", "false"));
    expect(api.patch).toHaveBeenLastCalledWith(`/oauth/connections/${uuidFor("Claude")}`, { customer_details: false });
  });

  it("customer details: a failed save leaves the switch where it was and says so", async () => {
    api.get.mockResolvedValue({ data: [row("Claude", { audience: "owner", customer_details: true })] });
    api.patch.mockRejectedValue({ response: { status: 500 } });
    renderCard();
    const sw = await screen.findByRole("switch");
    fireEvent.click(sw);
    expect(await screen.findByText(he.settings.security.common.error_retry)).toBeTruthy();
    expect(sw).toHaveAttribute("aria-checked", "true");
  });

  it("customer details: a connection that has ended leaves the list", async () => {
    api.get.mockResolvedValueOnce({ data: [row("Claude", { audience: "owner", customer_details: false })] });
    api.get.mockResolvedValue({ data: [] });
    api.patch.mockRejectedValue({ response: { status: 404 } });
    renderCard();
    fireEvent.click(await screen.findByRole("switch"));
    expect(await screen.findByText(C.empty, { exact: false })).toBeTruthy();
  });

  it("a payload that breaks the contract shows the error, not «no assistants»", async () => {
    api.get.mockResolvedValue({ data: [{ id: "not-a-uuid", app_name: "Claude" }] });
    renderCard();
    expect(await screen.findByText(he.settings.security.connected_apps.load_failed)).toBeTruthy();
    expect(screen.queryByText(C.empty, { exact: false })).toBeNull();
  });
});
