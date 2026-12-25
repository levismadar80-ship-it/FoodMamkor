/**
 * MEH-4818 — the main-photo suggestion in the owner's «תמונות» card, and the
 * «תמונה ראשית» mark under each thumbnail. The ranking itself is
 * photo-rank.test.js; here `rank` is injected, so these cover the states:
 * 0 / 1 / many photos × shown / turned down, and the two buttons.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import CoverSuggestion, { MainPhotoMark } from "@/components/dashboard/CoverSuggestion";

const C = he.dashboard.producer.images.cover;
const PHOTOS = ["https://cdn/a.jpg", "https://cdn/b.jpg", "https://cdn/c.jpg"];

function renderBox(images, rank, onMove = vi.fn()) {
  const utils = render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <CoverSuggestion images={images} rank={rank} onMove={onMove} />
    </NextIntlClientProvider>,
  );
  return { onMove, ...utils };
}

beforeEach(() => {
  window.localStorage.clear();
});

describe("CoverSuggestion", () => {
  it.each([[[]], [["https://cdn/a.jpg"]]])("does not rank or show anything with %j", async (images) => {
    const rank = vi.fn();
    renderBox(images, rank);
    await Promise.resolve();
    expect(rank).not.toHaveBeenCalled();
    expect(screen.queryByTestId("cover-suggestion")).toBeNull();
  });

  it("shows nothing when the ranking finds no better photo", async () => {
    const rank = vi.fn().mockResolvedValue(null);
    renderBox(PHOTOS, rank);
    await waitFor(() => expect(rank).toHaveBeenCalledWith(PHOTOS));
    expect(screen.queryByTestId("cover-suggestion")).toBeNull();
  });

  it("says why today's main photo is weak, and moves the suggested one", async () => {
    const rank = vi.fn().mockResolvedValue({ suggest: 2, flaw: "bars" });
    const { onMove } = renderBox(PHOTOS, rank);
    const box = await screen.findByTestId("cover-suggestion");
    expect(box.textContent).toContain(C.title);
    expect(box.textContent).toContain(`${C.reason.bars} ${C.ending}`);
    fireEvent.click(screen.getByRole("button", { name: C.accept }));
    expect(onMove).toHaveBeenCalledWith(2);
  });

  it("closes on «להשאיר» and stays closed for that pair after a reload", async () => {
    const rank = vi.fn().mockResolvedValue({ suggest: 1, flaw: "small" });
    const first = renderBox(PHOTOS, rank);
    fireEvent.click(await screen.findByRole("button", { name: C.keep }));
    expect(screen.queryByTestId("cover-suggestion")).toBeNull();
    first.unmount();

    renderBox(PHOTOS, rank);
    await waitFor(() => expect(rank).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId("cover-suggestion")).toBeNull();
  });

  it("asks again when the same photo is suggested over a different main photo", async () => {
    const rank = vi.fn().mockResolvedValue({ suggest: 1, flaw: "small" });
    const first = renderBox(PHOTOS, rank);
    fireEvent.click(await screen.findByRole("button", { name: C.keep }));
    first.unmount();

    renderBox(["https://cdn/z.jpg", ...PHOTOS.slice(1)], rank);
    expect(await screen.findByTestId("cover-suggestion")).toBeTruthy();
  });
});

describe("MainPhotoMark", () => {
  function renderMark(index) {
    const onMove = vi.fn();
    render(
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <MainPhotoMark index={index} onMove={onMove} />
      </NextIntlClientProvider>,
    );
    return onMove;
  }

  it("labels the first photo and offers no button on it", () => {
    renderMark(0);
    expect(screen.getByText(C.main_label)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("moves any other photo to the front", () => {
    const onMove = renderMark(2);
    fireEvent.click(screen.getByRole("button", { name: C.make_main }));
    expect(onMove).toHaveBeenCalledWith(2);
  });
});
