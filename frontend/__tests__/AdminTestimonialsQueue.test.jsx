/**
 * MEH-4271 chunk 4 — the admin's praise-screenshot queue.
 *
 * 0 businesses (empty state) / 1 business with 1 screenshot / many businesses
 * and screenshots; approving the last screenshot of a business drops the
 * business; a rejection sends status "rejected" to the right business.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import AdminTestimonialsPage from "@/app/[locale]/admin/testimonials/page";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), put: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a> }));

const shot = (n) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  url: `https://res.cloudinary.com/x/image/upload/s${n}.png`,
  status: "pending",
  created_at: "2026-12-04T09:00:00",
});
const biz = (n, shots) => ({ producer_id: `10000000-0000-4000-8000-00000000000${n}`, producer_name: `עסק ${n}`, items: shots });

function renderPage() {
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <AdminTestimonialsPage />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => vi.clearAllMocks());

describe("Admin praise-screenshot queue", () => {
  it("0 businesses: the empty state", async () => {
    api.get.mockResolvedValue({ data: [] });
    renderPage();
    expect(await screen.findByTestId("testimonial-queue-empty")).toBeTruthy();
    expect(screen.queryByTestId("testimonial-queue-row")).toBeNull();
  });

  it("many businesses, each with its screenshots", async () => {
    api.get.mockResolvedValue({ data: [biz(1, [shot(1), shot(2)]), biz(2, [shot(3)])] });
    renderPage();
    expect(await screen.findAllByTestId("testimonial-queue-row")).toHaveLength(2);
    expect(screen.getAllByTestId("testimonial-queue-shot")).toHaveLength(3);
    expect(screen.getByText("עסק 1").getAttribute("href")).toBe(`/admin/producers/${biz(1, []).producer_id}/edit`);
  });

  it("approving the only screenshot drops the business and shows the empty state", async () => {
    api.get.mockResolvedValue({ data: [biz(1, [shot(1)])] });
    api.put.mockResolvedValue({ data: {} });
    renderPage();
    fireEvent.click(await screen.findByTestId("testimonial-approve"));
    await screen.findByTestId("testimonial-queue-empty");
    expect(api.put).toHaveBeenCalledWith(`/admin/producers/${biz(1, []).producer_id}/testimonials/${shot(1).id}`, { status: "approved" });
  });

  it("rejecting one of two keeps the business with the other", async () => {
    api.get.mockResolvedValue({ data: [biz(1, [shot(1), shot(2)])] });
    api.put.mockResolvedValue({ data: {} });
    renderPage();
    await screen.findAllByTestId("testimonial-queue-shot");
    fireEvent.click(screen.getAllByTestId("testimonial-reject")[1]);
    await waitFor(() => expect(screen.getAllByTestId("testimonial-queue-shot")).toHaveLength(1));
    expect(api.put).toHaveBeenCalledWith(`/admin/producers/${biz(1, []).producer_id}/testimonials/${shot(2).id}`, { status: "rejected" });
    expect(screen.getByTestId("testimonial-queue-row")).toBeTruthy();
  });

  it("«מופיעים בדפים» lists live screenshots and takes one down", async () => {
    api.get.mockImplementation((_url, opts) =>
      Promise.resolve({ data: opts?.params?.status === "approved" ? [biz(2, [shot(5)])] : [] }),
    );
    api.put.mockResolvedValue({ data: {} });
    renderPage();
    await screen.findByTestId("testimonial-queue-empty");
    fireEvent.click(screen.getByRole("radio", { name: he.admin.testimonials.view_approved }));
    fireEvent.click(await screen.findByTestId("testimonial-take-down"));
    expect(screen.queryByTestId("testimonial-approve")).toBeNull();
    await screen.findByText(he.admin.testimonials.empty_approved);
    expect(api.put).toHaveBeenCalledWith(`/admin/producers/${biz(2, []).producer_id}/testimonials/${shot(5).id}`, { status: "rejected" });
  });

  it("a failed decision keeps the screenshot", async () => {
    api.get.mockResolvedValue({ data: [biz(1, [shot(1)])] });
    api.put.mockRejectedValue(new Error("500"));
    renderPage();
    fireEvent.click(await screen.findByTestId("testimonial-approve"));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(screen.getAllByTestId("testimonial-queue-shot")).toHaveLength(1);
  });
});
