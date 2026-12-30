/** Waiting rows show first; decided rows fold, also from a category that still waits. */
import React from "react";
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";
import { buttonLook } from "@/components/ui/button-look";
import Categories from "@/app/[locale]/admin/category-requests/page";

const { get, patch } = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: { get, patch } }));
vi.mock("@/lib/toast", () => ({
  showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const request = (id, status) => ({ id, status, producer_name: `עסק ${id}`, created_at: "2026-12-01T10:00:00Z" });

describe("category requests badge", () => {
  it("counts only the pending rows of a waiting group", async () => {
    get.mockResolvedValue({
      data: [
        {
          requested_name: "חליטות",
          count: 3,
          examples: ["תה נענע"],
          requests: [request("a", "pending"), request("b", "rejected"), request("c", "approved")],
        },
      ],
    });
    render(
      <NextIntlClientProvider locale="he" messages={he}>
        <Categories />
      </NextIntlClientProvider>,
    );
    const badge = await screen.findByText("1 ממתינה");
    expect(badge).toBeInTheDocument();
    // A name that ends in a digit or a dash must not trade places with the count.
    expect(screen.getAllByText("חליטות").every((el) => el.tagName === "BDI")).toBe(true);
  });

  it("folds the decided rows of a waiting category, and a reset brings one back once", async () => {
    const group = (a, b) => [
      { requested_name: "חליטות", count: 2, examples: [], requests: [request("a", a), request("b", b)] },
    ];
    get.mockResolvedValueOnce({ data: group("pending", "approved") });
    get.mockResolvedValueOnce({ data: group("approved", "approved") });
    get.mockResolvedValue({ data: group("approved", "pending") });
    patch.mockResolvedValue({ data: {} });
    render(
      <NextIntlClientProvider locale="he" messages={he}>
        <Categories />
      </NextIntlClientProvider>,
    );
    const actions = he.admin.category_requests.actions;
    await screen.findByText("עסק a");
    // One filled button on the screen, the wanted action; the rest are outlined.
    const filled = screen.getAllByRole("button").filter((b) => b.className.startsWith(buttonLook("primary", "sm")));
    expect(filled.map((b) => b.textContent)).toEqual([actions.approve]);
    const fold = () => screen.getByTestId("category-requests-decided");
    expect(within(fold()).getByText("עסק b")).toBeInTheDocument();
    expect(within(fold()).queryByText("עסק a")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: actions.approve }));
    await waitFor(() => expect(within(fold()).getByText("עסק a")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: actions.approve })).not.toBeInTheDocument();

    fireEvent.click(within(fold()).getAllByRole("button", { name: actions.reset })[1]);
    await screen.findByRole("button", { name: actions.approve });
    expect(screen.getAllByText("עסק b")).toHaveLength(1);
    expect(within(fold()).queryByText("עסק b")).not.toBeInTheDocument();
  });
});
