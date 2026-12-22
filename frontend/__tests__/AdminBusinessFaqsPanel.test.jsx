/**
 * MEH-3506 — the admin sees the questions and answers a business wrote and can
 * delete one, asked once. Real he.json copy.
 * Cells: 0 (empty line) · many (a row each) · delete (asks, then calls the
 * admin route and reloads) · load error.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const state = vi.hoisted(() => ({ result: { data: [], error: null, isLoading: false, mutate: vi.fn() } }));
const api = vi.hoisted(() => ({ delete: vi.fn() }));
vi.mock("@/lib/use-api", () => ({ useUserApi: () => state.result }));
vi.mock("@/lib/api", () => ({ default: api }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn() } }));

import { showToast } from "@/lib/toast";
import AdminBusinessFaqsPanel from "@/components/admin/AdminBusinessFaqsPanel";

const T = he.admin.business_faqs;
const show = (result) => {
  state.result = { data: [], error: null, isLoading: false, mutate: vi.fn(), ...result };
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem" onError={() => {}}>
      <AdminBusinessFaqsPanel producerId="p1" />
    </NextIntlClientProvider>,
  );
};
const faq = (id) => ({ id, question: `שאלה ${id}`, answer: `תשובה ${id}` });

beforeEach(() => api.delete.mockReset());

describe("AdminBusinessFaqsPanel (MEH-3506)", () => {
  it("nothing written: the empty line", () => {
    show({});
    expect(screen.getByTestId("admin-business-faqs-empty")).toHaveTextContent(T.empty);
  });

  it("two questions: a row each, and a delete asks once", async () => {
    show({ data: [faq("1"), faq("2")] });
    expect(screen.getAllByTestId("admin-business-faq").map((r) => r.textContent.includes("תשובה 2"))).toEqual([false, true]);
    api.delete.mockResolvedValue({ data: {} });
    fireEvent.click(screen.getAllByTestId("admin-business-faq-delete")[1]);
    expect(api.delete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("admin-business-faq-delete-confirm"));
    await waitFor(() => expect(state.result.mutate).toHaveBeenCalled());
    expect(api.delete).toHaveBeenCalledWith("/admin/producers/p1/faqs/2");
  });

  it("a failed delete keeps the row and says so; one already gone reloads", async () => {
    show({ data: [faq("1")] });
    api.delete.mockRejectedValueOnce({ response: { status: 500 } }).mockRejectedValueOnce({ response: { status: 404 } });
    fireEvent.click(screen.getByTestId("admin-business-faq-delete"));
    fireEvent.click(screen.getByTestId("admin-business-faq-delete-confirm"));
    await waitFor(() => expect(showToast.error).toHaveBeenCalledWith(he.dashboard.producer.faq.delete_error));
    expect(state.result.mutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("admin-business-faq-delete-confirm"));
    await waitFor(() => expect(state.result.mutate).toHaveBeenCalled());
  });

  it("a load error says so", () => {
    show({ data: undefined, error: new Error("x") });
    expect(screen.getByRole("alert")).toHaveTextContent(T.load_error);
  });
});
