/**
 * MEH-4818 — choosing the main photo in the owner's «תמונות» card: the move
 * saves at once with the new order, the toast puts the old order back, and a
 * refused save leaves the gallery as it was.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { showToast, dismissToast } from "@/lib/toast";
import { UNDO_MS } from "@/lib/use-undo-delete";
import { ImagesCard } from "@/app/[locale]/producer/dashboard/edit/cards";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn() },
}));
vi.mock("@/lib/photo-rank-browser", () => ({ rankGallery: vi.fn().mockResolvedValue(null) }));
vi.mock("@/lib/toast", () => ({
  showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  dismissToast: vi.fn(),
}));

const C = he.dashboard.producer.images.cover;
const PHOTOS = ["https://cdn/a.jpg", "https://cdn/b.jpg", "https://cdn/c.jpg"];

function renderCard(images) {
  const onSave = vi.fn();
  const utils = render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <ImagesCard profile={{ images, status: "approved" }} onSave={onSave} />
    </NextIntlClientProvider>,
  );
  return { onSave, ...utils };
}

const thumbSrcs = (container) => [...container.querySelectorAll("img")].map((img) => img.getAttribute("src"));

beforeEach(() => {
  vi.clearAllMocks();
  api.put.mockResolvedValue({ data: {} });
});

describe("ImagesCard main photo", () => {
  it("marks one photo as main and offers no move with a single photo", () => {
    renderCard(["https://cdn/a.jpg"]);
    expect(screen.getByText(C.main_label)).toBeTruthy();
    expect(screen.queryByRole("button", { name: new RegExp(`^${C.make_main}`) })).toBeNull();
  });

  it("moves the picked photo first and saves that order at once", async () => {
    const { onSave, container } = renderCard(PHOTOS);
    fireEvent.click(screen.getByRole("button", { name: `${C.make_main} 3` }));

    const next = ["https://cdn/c.jpg", "https://cdn/a.jpg", "https://cdn/b.jpg"];
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ images: next }));
    expect(api.put).toHaveBeenCalledWith("/producers/me", expect.objectContaining({ images: next }));
    expect(thumbSrcs(container)[0]).toContain("c.jpg");
    expect(showToast.success).toHaveBeenCalledWith(
      C.moved,
      expect.objectContaining({ duration: UNDO_MS, action: expect.anything() }),
    );
  });

  it("puts the old order back from the toast", async () => {
    const { onSave } = renderCard(PHOTOS);
    fireEvent.click(screen.getByRole("button", { name: `${C.make_main} 2` }));
    await waitFor(() => expect(showToast.success).toHaveBeenCalled());

    showToast.success.mock.calls[0][1].action.onClick();
    await waitFor(() => expect(onSave).toHaveBeenLastCalledWith({ images: PHOTOS }));
  });

  it("keeps the old order when the server refuses the save", async () => {
    api.put.mockRejectedValueOnce({ response: { data: { detail: "x" } } });
    const { container } = renderCard(PHOTOS);
    fireEvent.click(screen.getByRole("button", { name: `${C.make_main} 3` }));

    await waitFor(() => expect(thumbSrcs(container)[0]).toContain("a.jpg"));
    expect(showToast.success).not.toHaveBeenCalled();
  });

  // Review of PR #7784: a move used to save the whole local list, so a photo
  // removed but not yet saved was saved as removed, and the server deleted it.
  it("on a card with an unsaved removal, only reorders and waits for «שמירה»", async () => {
    const { container } = renderCard(PHOTOS);
    fireEvent.click(screen.getByRole("button", { name: `${he.dashboard.producer.images.remove_aria} 2` }));
    fireEvent.click(screen.getByRole("button", { name: `${C.make_main} 2` }));

    expect(thumbSrcs(container)[0]).toContain("c.jpg");
    expect(api.put).not.toHaveBeenCalled();
    expect(showToast.success).not.toHaveBeenCalled();
  });

  it("closes the undo toast when another change comes after the move", async () => {
    renderCard(PHOTOS);
    fireEvent.click(screen.getAllByRole("button", { name: new RegExp(`^${C.make_main}`) })[0]);
    await waitFor(() => expect(showToast.success).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: `${he.dashboard.producer.images.remove_aria} 3` }));
    expect(dismissToast).toHaveBeenCalledWith("cover-moved");
  });
});
