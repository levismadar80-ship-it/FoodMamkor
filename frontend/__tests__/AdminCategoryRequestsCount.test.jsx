/** A waiting group's badge counts what still waits; a decided group shows its total. */
import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";
import Categories from "@/app/[locale]/admin/category-requests/page";

const get = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", () => ({ default: { get, patch: vi.fn() } }));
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
    const badge = await screen.findByText(`1 ${he.admin.category_requests.request_one}`);
    expect(badge).toBeInTheDocument();
  });
});
