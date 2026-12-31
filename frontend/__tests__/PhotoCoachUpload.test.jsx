/**
 * MEH-4817 — what is uploaded after the before/after window, through the real
 * ImagesCard and he.json. Only the canvas step (checkPhotos) is faked.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { checkPhotos } from "@/lib/photo-coach-browser";
import { ImagesCard } from "@/app/[locale]/producer/dashboard/edit/cards";

vi.mock("@/i18n/navigation", async () => ({
  Link: (await import("./helpers/plain-link")).PlainLink,
}));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }));
vi.mock("@/lib/photo-coach-browser", () => ({ checkPhotos: vi.fn() }));

const C = he.dashboard.producer.images.coach;
const file = (name) => new File(["x"], name, { type: "image/jpeg" });
const clean = { file: file("clean.jpg"), improved: null, issues: [] };
const dark = { file: file("dark.jpg"), improved: file("dark-better.jpg"), issues: ["light"] };
const bars = { file: file("bars.jpg"), improved: file("bars-better.jpg"), issues: ["bars", "light", "small"] };
const tiny = { file: file("tiny.jpg"), improved: null, issues: ["small"] };

async function pick(photos) {
  checkPhotos.mockResolvedValue(photos);
  const { container } = render(
    <NextIntlClientProvider locale="he" messages={he}>
      <ImagesCard profile={{ images: [] }} onSave={vi.fn()} />
    </NextIntlClientProvider>,
  );
  fireEvent.change(container.querySelector('input[type="file"]'), {
    target: { files: photos.map((p) => p.file) },
  });
  await waitFor(() => expect(checkPhotos).toHaveBeenCalled());
}
const sent = () => api.post.mock.calls.map(([, fd]) => fd.get("file").name);

beforeEach(() => {
  vi.clearAllMocks();
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
  api.put.mockResolvedValue({ data: {} });
  api.post.mockResolvedValue({ data: { url: "https://cdn/new.jpg" } });
});

describe("photo check before upload", () => {
  it("photos with nothing to fix go straight up, no window", async () => {
    await pick([clean]);
    await waitFor(() => expect(sent()).toEqual(["clean.jpg"]));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closed, the focus is back on the control that chose the photos", async () => {
    // The browser drops the focus while the control is disabled for the check; jsdom keeps it.
    checkPhotos.mockImplementation(async () => {
      /** @type {HTMLElement} */ (document.activeElement).blur();
      return [dark];
    });
    const { container } = render(
      <NextIntlClientProvider locale="he" messages={he}>
        <ImagesCard profile={{ images: [] }} onSave={vi.fn()} />
      </NextIntlClientProvider>,
    );
    const input = container.querySelector('input[type="file"]');
    input.focus();
    fireEvent.change(input, { target: { files: [dark.file] } });
    await screen.findByRole("dialog");
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(input).toHaveFocus();
  });

  it("one photo: shows before and after, and uploads the improved one", async () => {
    await pick([dark]);
    const dialog = await screen.findByRole("dialog");
    const group = within(dialog).getByRole("group", { name: new RegExp(C.fixed_light) });
    expect(within(group).getByRole("radio", { name: C.before })).not.toBeChecked();
    expect(within(group).getByRole("radio", { name: C.after })).toBeChecked();
    expect(within(dialog).queryByText(/יעלו כמו|תעלה כמו/)).toBeNull();
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "העלאת התמונה" }));
    await waitFor(() => expect(sent()).toEqual(["dark-better.jpg"]));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("she picks the original: the photo goes up exactly as she took it", async () => {
    await pick([dark]);
    fireEvent.click(await screen.findByRole("radio", { name: C.before }));
    fireEvent.click(screen.getByRole("button", { name: "העלאת התמונה" }));
    await waitFor(() => expect(sent()).toEqual(["dark.jpg"]));
  });

  it("many: one window, each photo its own choice, clean ones not listed, order kept", async () => {
    await pick([clean, dark, bars, tiny]);
    await screen.findByRole("dialog");
    expect(screen.getAllByTestId("photo-coach-row")).toHaveLength(3);
    expect(screen.getAllByText(C.tip_small)).toHaveLength(2);
    expect(screen.getByText("עוד תמונה אחת תעלה כמו שהיא.")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("radio", { name: C.before })[0]);
    fireEvent.click(screen.getByRole("button", { name: "העלאת 4 התמונות" }));
    await waitFor(() => expect(sent()).toEqual(["clean.jpg", "dark.jpg", "bars-better.jpg", "tiny.jpg"]));
  });

  it("a photo we cannot fix gets the advice and no choice", async () => {
    await pick([tiny]);
    expect(await screen.findByText(C.tip_small)).toBeInTheDocument();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByText(C.subtitle)).toBeNull();
  });

  it("many: a photo with advice can be left out, and the button counts what is left", async () => {
    await pick([dark, tiny]);
    fireEvent.click(await screen.findByRole("button", { name: /הסרת התמונה/ }));
    expect(screen.getAllByTestId("photo-coach-row")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "העלאת התמונה" }));
    await waitFor(() => expect(sent()).toEqual(["dark-better.jpg"]));
  });

  it("cancel uploads nothing", async () => {
    await pick([dark]);
    fireEvent.click(await screen.findByRole("button", { name: "ביטול" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.post).not.toHaveBeenCalled();
    expect(api.put).not.toHaveBeenCalled();
  });
});
