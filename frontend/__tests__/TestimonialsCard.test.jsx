/**
 * MEH-4271 chunk 3 — the owner's «המלצות שקיבלת» card.
 *
 * 0 / 1 / many screenshots, each with its status; upload appends a pending
 * one and shows the review-link nudge; delete removes one; at the cap the
 * upload control is gone; a 409 shows the server's Hebrew message.
 */
import { confirmAsked } from "./helpers/ask-first";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import SHARED from "@/lib/server-constants.json";
import api from "@/lib/api";
import { buttonLook } from "@/components/ui/Button";
import TestimonialsCard from "@/components/producer/TestimonialsCard";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));

const copy = he.dashboard.producer.testimonials;
const row = (i, status = "pending") => ({
  id: `00000000-0000-4000-8000-00000000000${i}`,
  url: `https://res.cloudinary.com/x/image/upload/s${i}.png`,
  status,
  created_at: "2026-12-04T09:00:00",
});

function renderCard() {
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <TestimonialsCard />
    </NextIntlClientProvider>,
  );
}

function pickFile() {
  const input = screen.getByTestId("testimonials-input");
  fireEvent.change(input, { target: { files: [new File(["x"], "s.png", { type: "image/png" })] } });
}

beforeEach(() => vi.clearAllMocks());

describe("TestimonialsCard", () => {
  it("a failed read says so, and «נסו שוב» brings the screenshots", async () => {
    api.get.mockRejectedValueOnce(new Error("network")).mockResolvedValue({ data: [row(1)] });
    renderCard();
    expect(await screen.findByTestId("testimonials-load-error")).toHaveTextContent(he.dashboard.producer.section_errors.tools);
    expect(screen.queryByTestId("testimonials-input")).toBeNull();
    fireEvent.click(screen.getByTestId("testimonials-load-error-retry"));
    expect(await screen.findByTestId("testimonial-item")).toBeInTheDocument();
    expect(screen.queryByTestId("testimonials-load-error")).toBeNull();
  });

  it("0 screenshots: no list, upload offered, no nudge", async () => {
    api.get.mockResolvedValue({ data: [] });
    renderCard();
    await screen.findByTestId("testimonials-input");
    expect(screen.queryByTestId("testimonials-list")).toBeNull();
    expect(screen.queryByTestId("testimonials-nudge")).toBeNull();
    expect(screen.getByText(copy.hint.replace("{max}", String(SHARED.max_testimonial_images)))).toBeTruthy();
  });

  // 23/12: the label's colour class named a token that does not exist, so it
  // was dark text on the dark green button.
  it("the upload button has the look of the site's filled buttons", async () => {
    api.get.mockResolvedValue({ data: [] });
    renderCard();
    await screen.findByTestId("testimonials-input");
    expect(screen.getByText(copy.upload_cta).closest("label")).toHaveClass(buttonLook("primary", "sm"));
  });

  it("1 screenshot shows its status", async () => {
    api.get.mockResolvedValue({ data: [row(1, "rejected")] });
    renderCard();
    expect(await screen.findByText(copy.rejected)).toBeTruthy();
    expect(screen.getAllByTestId("testimonial-item")).toHaveLength(1);
  });

  it("many screenshots, each with its own status", async () => {
    api.get.mockResolvedValue({ data: [row(1, "approved"), row(2, "pending"), row(3, "rejected")] });
    renderCard();
    await screen.findByTestId("testimonials-list");
    const statuses = screen.getAllByTestId("testimonial-item").map((el) => el.getAttribute("data-status"));
    expect(statuses).toEqual(["approved", "pending", "rejected"]);
    expect(screen.getByText(copy.approved)).toBeTruthy();
    expect(screen.getByText(copy.pending)).toBeTruthy();
  });

  it("upload appends a pending screenshot and shows the nudge", async () => {
    api.get.mockResolvedValue({ data: [] });
    api.post.mockResolvedValue({ data: row(4) });
    renderCard();
    await screen.findByTestId("testimonials-input");
    pickFile();
    await screen.findByTestId("testimonials-nudge");
    expect(api.post).toHaveBeenCalledWith("/producers/me/testimonials", expect.any(FormData));
    expect(screen.getAllByTestId("testimonial-item")).toHaveLength(1);
  });

  it("delete removes the screenshot", async () => {
    api.get.mockResolvedValue({ data: [row(1), row(2)] });
    api.delete.mockResolvedValue({ status: 204 });
    renderCard();
    await screen.findByTestId("testimonials-list");
    fireEvent.click(screen.getAllByTestId("testimonial-delete")[0]);
    confirmAsked(api.delete);
    await waitFor(() => expect(screen.getAllByTestId("testimonial-item")).toHaveLength(1));
    expect(api.delete).toHaveBeenCalledWith(`/producers/me/testimonials/${row(1).id}`);
  });

  it("at the cap the upload control is gone", async () => {
    const full = Array.from({ length: SHARED.max_testimonial_images }, (_, i) => row(i % 10, "approved"));
    api.get.mockResolvedValue({ data: full.map((r, i) => ({ ...r, id: `00000000-0000-4000-8000-0000000001${String(i).padStart(2, "0")}` })) });
    renderCard();
    await screen.findByTestId("testimonials-list");
    expect(screen.queryByTestId("testimonials-input")).toBeNull();
  });

  it("a refused upload shows the server's Hebrew message and no nudge", async () => {
    api.get.mockResolvedValue({ data: [] });
    const message = he.error.api.testimonial_cap.replace("{max}", "10");
    api.post.mockRejectedValue({ response: { status: 409, data: { detail: { code: "testimonial_cap", message, params: { max: 10 } } } } });
    renderCard();
    await screen.findByTestId("testimonials-input");
    pickFile();
    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.queryByTestId("testimonials-nudge")).toBeNull();
  });
});
