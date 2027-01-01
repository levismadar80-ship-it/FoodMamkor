/**
 * MEH-4425, MEH-4821 — the connected product list of catalog sync. The matrix
 * (5-state rule): connections 0 (nothing offered / a sheet offered) / 1 sheet / 1 CSV / many;
 * a read with 0 / 1 / many skipped rows; a shorter list → confirm; a failed
 * read; disconnect with its inline confirm. Rendered with the real he.json so
 * the approved strings are read, not keys.
 */
import { useState } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import CatalogSync from "@/components/CatalogSync";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));

const C = he.settings.products.catalog_sync;
const P = he.settings.products;
const fill = (s, vars) => Object.entries(vars).reduce((a, [k, v]) => a.replace(`{${k}}`, String(v)), s);

const conn = (extra = {}) => ({
  id: "11111111-1111-4111-8111-111111111111", kind: "sheet", source_url: "https://docs.google.com/spreadsheets/d/x", status: "active",
  is_primary: true, last_run_at: "2026-12-14T08:00:00", last_ok_at: "2026-12-14T08:00:00", failure_count: 0, ...extra,
});
const run = (extra = {}) => ({
  connection: conn(), outcome: "ok", items_seen: 3, items_created: 2, items_updated: 1, items_skipped: 0,
  row_errors: [], row_errors_truncated: false, ...extra,
});

const SHEET = "https://docs.google.com/spreadsheets/d/x";

/** `offered`: the sheet she has just imported and asked to connect. */
function mount(connections = [], hidden = false, offered = null) {
  api.get.mockResolvedValue({ data: connections });
  const onSynced = vi.fn();
  onSynced.connected = vi.fn();
  function Host({ h }) {
    const [sheet, setSheet] = useState(offered);
    return (
      <NextIntlClientProvider locale="he" messages={he}>
        <CatalogSync hidden={h} offered={sheet} onOfferClosed={() => setSheet(null)} onConnected={onSynced.connected} onSynced={onSynced} />
      </NextIntlClientProvider>
    );
  }
  const { rerender } = render(<Host h={hidden} />);
  onSynced.setHidden = (h) => rerender(<Host h={h} />);
  return onSynced;
}

const openPanel = () => screen.findByTestId("catalog-panel");

beforeEach(() => vi.clearAllMocks());

describe("CatalogSync — not connected", () => {
  it("nothing offered: no panel and no button, and the host hears none is connected", async () => {
    const onSynced = mount([]);
    await waitFor(() => expect(onSynced.connected).toHaveBeenCalledWith(false));
    expect(screen.queryByTestId("catalog-panel")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("offered: explains, and cancel closes it", async () => {
    mount([], false, SHEET);
    const panel = await openPanel();
    expect(panel).toHaveTextContent(C.how);
    fireEvent.click(within(panel).getByRole("button", { name: P.cancel_edit_cta }));
    expect(screen.queryByTestId("catalog-panel")).toBeNull();
  });

  it("without consent nothing is sent", async () => {
    mount([], false, SHEET);
    await openPanel();
    fireEvent.click(screen.getByTestId("catalog-submit"));
    expect(await screen.findByText(C.consent_required)).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("connects a sheet: sends the link with consent, closes, reloads the products", async () => {
    const onSynced = mount([], false, SHEET);
    await openPanel();
    fireEvent.click(screen.getByTestId("catalog-consent"));
    api.post.mockResolvedValueOnce({ data: run() });
    api.get.mockResolvedValue({ data: [conn()] });
    fireEvent.click(screen.getByTestId("catalog-submit"));
    await waitFor(() => expect(onSynced).toHaveBeenCalledTimes(1));
    expect(api.post).toHaveBeenCalledWith("/producers/me/catalog-connections/sheet",
      { url: SHEET, consent: true, adopt: true });
    const result = await screen.findByTestId("catalog-result");
    expect(result).toHaveTextContent(C.result_title);
    expect(result).toHaveTextContent(fill(C.result_created, { count: 2 }));
    expect(result).toHaveTextContent(fill(C.result_updated, { count: 1 }));
    expect(result).not.toHaveTextContent(fill(C.result_skipped, { count: 0 }));
    expect(screen.getByTestId("catalog-connected")).toHaveTextContent(C.connected_title);
  });

  it("a failed read shows the server's error and keeps the panel", async () => {
    mount([], false, SHEET);
    await openPanel();
    fireEvent.click(screen.getByTestId("catalog-consent"));
    api.post.mockRejectedValueOnce({ response: { status: 422, data: { detail: { code: "catalog_too_big" } } } });
    fireEvent.click(screen.getByTestId("catalog-submit"));
    await waitFor(() => expect(screen.getByTestId("catalog-panel").textContent).not.toContain(he.screenshot_import.list_reading));
    expect(screen.getByTestId("catalog-panel")).toBeInTheDocument();
    expect(screen.queryByTestId("catalog-result")).toBeNull();
  });
});

describe("CatalogSync — a read's result", () => {
  async function connectWith(r) {
    const onSynced = mount([], false, SHEET);
    await openPanel();
    fireEvent.click(screen.getByTestId("catalog-consent"));
    api.post.mockResolvedValueOnce({ data: r });
    api.get.mockResolvedValue({ data: [conn(r.outcome === "aborted" ? { status: "paused" } : {})] });
    fireEvent.click(screen.getByTestId("catalog-submit"));
    await screen.findByTestId("catalog-result");
    return onSynced;
  }

  it("1 skipped row: its line, with the reason in words", async () => {
    await connectWith(run({ items_skipped: 1, row_errors: [{ row: 4, reason: "missing_name" }] }));
    const errors = screen.getByTestId("catalog-row-errors");
    expect(errors).toHaveTextContent(fill(C.row_line, { row: 4, reason: C.reason.missing_name }));
    expect(screen.getByTestId("catalog-result")).toHaveTextContent(fill(C.result_skipped, { count: 1 }));
  });

  it("many skipped rows, truncated, and an unknown reason", async () => {
    await connectWith(run({ items_skipped: 3, row_errors_truncated: true, row_errors: [
      { row: 2, reason: "duplicate" }, { row: 3, reason: "unknown_stock" }, { row: 9, reason: "new_code" },
    ] }));
    const items = within(screen.getByTestId("catalog-row-errors")).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(items[2]).toHaveTextContent(fill(C.row_line, { row: 9, reason: C.reason.other }));
    expect(screen.getByText(C.rows_more)).toBeInTheDocument();
  });

  it("an unreadable price has its own reason, not «other»", async () => {
    await connectWith(run({ row_errors: [{ row: 2, reason: "unknown_price" }] }));
    expect(C.reason.unknown_price).toBeTruthy();
    expect(screen.getByTestId("catalog-row-errors")).toHaveTextContent(fill(C.row_line, { row: 2, reason: C.reason.unknown_price }));
  });

  it("a shorter list changes nothing until confirmed, then reads again with confirm_shrink", async () => {
    const onSynced = await connectWith(run({ outcome: "aborted", items_created: 0, items_updated: 0 }));
    expect(onSynced).not.toHaveBeenCalled();
    expect(screen.getByTestId("catalog-result")).toHaveTextContent(C.aborted);
    expect(screen.getByTestId("catalog-connection")).not.toHaveTextContent(C.paused);
    api.post.mockResolvedValueOnce({ data: run() });
    api.get.mockResolvedValue({ data: [conn()] });
    fireEvent.click(screen.getByTestId("catalog-confirm-shrink"));
    await waitFor(() => expect(onSynced).toHaveBeenCalledTimes(1));
    expect(api.post).toHaveBeenLastCalledWith("/producers/me/catalog-connections/11111111-1111-4111-8111-111111111111/run?confirm_shrink=true");
  });
});

describe("CatalogSync — CSV and failures", () => {
  it("a shorter CSV: confirm re-sends the same file with confirm_shrink", async () => {
    const onSynced = mount([conn({ kind: "csv", source_url: "products.csv" })]);
    await screen.findByTestId("catalog-upload-new");
    const file = new File(["שם\nלחם"], "products.csv", { type: "text/csv" });
    const csvConn = conn({ kind: "csv", source_url: "products.csv", status: "paused" });
    api.post.mockResolvedValueOnce({ data: run({ outcome: "aborted", connection: csvConn }) });
    api.get.mockResolvedValue({ data: [csvConn] });
    fireEvent.change(screen.getByTestId("catalog-file-input"), { target: { files: [file] } });
    expect(await screen.findByTestId("catalog-confirm-shrink")).toBeInTheDocument();
    expect(screen.queryByTestId("catalog-panel")).toBeNull();
    // The paused note is not repeated under the abort sentence.
    expect(screen.getByTestId("catalog-connection")).not.toHaveTextContent(C.paused_csv);
    api.post.mockResolvedValueOnce({ data: run({ connection: conn({ kind: "csv", source_url: "products.csv" }) }) });
    fireEvent.click(screen.getByTestId("catalog-confirm-shrink"));
    await waitFor(() => expect(onSynced).toHaveBeenCalledTimes(1));
    const [path, body] = api.post.mock.calls[1];
    expect(path).toBe("/producers/me/catalog-connections/csv");
    expect(body.get("file").name).toBe("products.csv");
    expect(body.get("confirm_shrink")).toBe("true");
  });

  it("connected CSV: a new file is sent at once, without the panel", async () => {
    mount([conn({ kind: "csv", source_url: "list.csv" })]);
    await screen.findByTestId("catalog-upload-new");
    api.post.mockResolvedValueOnce({ data: run({ connection: conn({ kind: "csv", source_url: "new.csv" }) }) });
    const file = new File(["שם\nלחם"], "new.csv", { type: "text/csv" });
    fireEvent.change(screen.getByTestId("catalog-file-input"), { target: { files: [file] } });
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    expect(api.post.mock.calls[0][0]).toBe("/producers/me/catalog-connections/csv");
  });

  it("the list of connections fails to load: an error, and no connect button", async () => {
    api.get.mockRejectedValue(new Error("network"));
    render(
      <NextIntlClientProvider locale="he" messages={he}>
        <CatalogSync offered={SHEET} onSynced={vi.fn()} />
      </NextIntlClientProvider>,
    );
    expect(await screen.findByText(C.load_error)).toBeInTheDocument();
    expect(screen.queryByTestId("catalog-panel")).toBeNull();
  });
});

describe("CatalogSync — connected", () => {
  it("1 sheet: when it was last updated, «update now» reads it again", async () => {
    const onSynced = mount([conn()]);
    const row = await screen.findByTestId("catalog-connection");
    expect(row).toHaveTextContent(C.source_sheet);
    api.post.mockResolvedValueOnce({ data: run() });
    fireEvent.click(screen.getByTestId("catalog-run"));
    await waitFor(() => expect(onSynced).toHaveBeenCalledTimes(1));
    expect(api.post).toHaveBeenCalledWith("/producers/me/catalog-connections/11111111-1111-4111-8111-111111111111/run");
  });

  it("1 CSV never read: its file name, «not updated yet», a new-file button", async () => {
    mount([conn({ kind: "csv", source_url: "list.csv", last_ok_at: null, status: "error" })]);
    const row = await screen.findByTestId("catalog-connection");
    expect(row).toHaveTextContent(fill(C.kind_csv, { name: "list.csv" }));
    expect(row).toHaveTextContent(C.never_ok);
    expect(row).toHaveTextContent(C.failed_last);
    expect(screen.getByTestId("catalog-upload-new")).toHaveTextContent(C.upload_new);
  });

  it("many: one row each; hidden while a product form is open", async () => {
    const onSynced = mount([conn(), conn({ id: "22222222-2222-4222-8222-222222222222", is_primary: false })]);
    const rows = await screen.findAllByTestId("catalog-connection");
    expect(rows).toHaveLength(2);
    // Only the primary list writes: the other says so and offers no update.
    expect(rows[1]).toHaveTextContent(C.not_primary);
    expect(within(rows[1]).queryByTestId("catalog-run")).toBeNull();
    expect(within(rows[0]).getByTestId("catalog-run")).toBeInTheDocument();
    onSynced.setHidden(true);
    expect(screen.queryByTestId("catalog-connected")).toBeNull();
  });

  it("disconnect asks first; cancel keeps it, yes deletes it", async () => {
    mount([conn()]);
    fireEvent.click(await screen.findByTestId("catalog-disconnect"));
    const confirm = screen.getByTestId("catalog-disconnect-confirm");
    expect(confirm).toHaveTextContent(C.disconnect_question);
    fireEvent.click(within(confirm).getByRole("button", { name: P.cancel_edit_cta }));
    expect(api.delete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("catalog-disconnect"));
    api.delete.mockResolvedValueOnce({});
    api.get.mockResolvedValue({ data: [] });
    fireEvent.click(within(screen.getByTestId("catalog-disconnect-confirm")).getByRole("button", { name: C.disconnect }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith("/producers/me/catalog-connections/11111111-1111-4111-8111-111111111111"));
    await waitFor(() => expect(screen.queryByTestId("catalog-connected")).toBeNull());
  });
});
