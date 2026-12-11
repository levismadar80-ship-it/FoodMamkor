/**
 * MEH-4569 chunk 4 — the admin sees a business's live updates and can delete
 * one, asked once. Real he.json copy.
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

import AdminBusinessPostsPanel from "@/components/admin/AdminBusinessPostsPanel";

const T = he.admin.business_posts;
const post = (id) => ({ id: String(id), body: `עדכון ${id}`, image_url: null, created_at: "2026-12-11T10:00:00", expires_at: "2027-01-10T10:00:00" });
const renderPanel = () =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem" onError={() => {}}>
      <AdminBusinessPostsPanel producerId="p1" />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  state.result = { data: [], error: null, isLoading: false, mutate: vi.fn() };
  api.delete.mockReset();
});

describe("AdminBusinessPostsPanel (MEH-4569)", () => {
  it("no live updates: the empty line", () => {
    renderPanel();
    expect(screen.getByTestId("admin-business-posts-empty").textContent).toBe(T.empty);
  });

  it("two live updates: a row each, with their dates", () => {
    state.result.data = [post(1), post(2)];
    renderPanel();
    const rows = screen.getAllByTestId("admin-business-post");
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("עדכון 1");
    expect(rows[0].textContent).toContain("מוצג עד");
  });

  it("delete asks once, then removes through the admin route", async () => {
    state.result.data = [post(1)];
    api.delete.mockResolvedValue({ data: {} });
    renderPanel();
    fireEvent.click(screen.getByTestId("admin-business-post-delete"));
    expect(api.delete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("admin-business-post-delete-confirm"));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith("/admin/producers/p1/posts/1"));
    await waitFor(() => expect(state.result.mutate).toHaveBeenCalled());
  });

  it("a load error says so", () => {
    state.result = { data: undefined, error: new Error("x"), isLoading: false, mutate: vi.fn() };
    renderPanel();
    expect(screen.getByText(he.producer.posts.load_error)).toBeTruthy();
  });
});
