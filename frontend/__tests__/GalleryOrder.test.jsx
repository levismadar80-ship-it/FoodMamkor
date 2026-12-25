/**
 * MEH-4827 — «סידור התמונות» in the owner's «תמונות» card: the arrows move a
 * photo, «סיום» saves only a new order, and never an unsaved removal.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { trackEvent } from "@/lib/analytics";
import { showToast } from "@/lib/toast";
import { ImagesCard } from "@/app/[locale]/producer/dashboard/edit/cards";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/photo-rank-browser", () => ({ rankGallery: vi.fn().mockResolvedValue(null) }));
vi.mock("@/lib/toast", () => ({
  showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  dismissToast: vi.fn(),
}));

const I = he.dashboard.producer.images;
const R = I.reorder;
const [A, B, C] = ["https://cdn/a.jpg", "https://cdn/b.jpg", "https://cdn/c.jpg"];
const at = (text, number) => text.replace("{number}", String(number));

function renderCard(images) {
  const onSave = vi.fn();
  const reportDirty = vi.fn();
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <ImagesCard profile={{ images, status: "approved" }} onSave={onSave} reportDirty={reportDirty} />
    </NextIntlClientProvider>,
  );
  return { onSave, reportDirty };
}
const click = (name) => fireEvent.click(screen.getByRole("button", { name }));
const order = () =>
  screen.getAllByTestId("gallery-order-row").map((row) => row.querySelector("img").getAttribute("src"));

beforeEach(() => {
  vi.clearAllMocks();
  api.put.mockResolvedValue({ data: {} });
});

describe("«סידור התמונות»", () => {
  it.each([[[]], [[A]], [[A, B]]])("is not offered with %j", (images) => {
    renderCard(images);
    expect(screen.queryByRole("button", { name: R.open_cta })).toBeNull();
  });

  it("opens a list in place of the grid and the upload, and marks the main photo", () => {
    renderCard([A, B, C]);
    click(R.open_cta);
    expect(order()).toEqual([A, B, C]);
    expect(screen.getByRole("list", { name: R.list_aria })).toHaveFocus();
    expect(screen.queryByTestId("images-dropzone")).toBeNull();
    expect(screen.queryByRole("button", { name: I.save_cta })).toBeNull();
    const [first, second] = screen.getAllByTestId("gallery-order-row");
    expect(within(first).getByText(I.cover.main_label)).toBeInTheDocument();
    expect(within(second).getByText(at(I.coach.photo_n, 2))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: at(R.move_up_aria, 1) })).toBeDisabled();
    expect(screen.getByRole("button", { name: at(R.move_down_aria, 3) })).toBeDisabled();
  });

  it("moves with an arrow, keeps focus on the photo, says where it is, and saves once on «סיום»", async () => {
    const { onSave, reportDirty } = renderCard([A, B, C]);
    click(R.open_cta);
    click(at(R.move_up_aria, 3));
    expect(order()).toEqual([A, C, B]);
    expect(screen.getByRole("button", { name: at(R.move_up_aria, 2) })).toHaveFocus();
    click(at(R.move_up_aria, 2));
    expect(order()).toEqual([C, A, B]);
    // «up» is off on the first row, so focus goes to that photo's «down».
    expect(screen.getByRole("button", { name: at(R.move_down_aria, 1) })).toHaveFocus();
    expect(screen.getByText("תמונה 2 עברה למקום 1 מתוך 3")).toBeInTheDocument();
    expect(reportDirty).toHaveBeenLastCalledWith("images", true);
    expect(api.put).not.toHaveBeenCalled();

    click(R.done_cta);
    await waitFor(() => expect(screen.queryByTestId("gallery-order")).toBeNull());
    expect(api.put).toHaveBeenCalledTimes(1);
    expect(api.put.mock.calls[0][1].images).toEqual([C, A, B]);
    expect(onSave).toHaveBeenCalledWith({ images: [C, A, B] });
    expect(trackEvent).toHaveBeenCalledWith("main_photo_changed", { how: "reorder", from_index: 2, photo_count: 3 });
  });

  it("sends nothing when the order did not change", async () => {
    renderCard([A, B, C]);
    click(R.open_cta);
    click(R.done_cta);
    await waitFor(() => expect(screen.queryByTestId("gallery-order")).toBeNull());
    expect(api.put).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole("button", { name: R.open_cta })).toHaveFocus());
  });

  it("does not report a main photo when only the others moved", async () => {
    renderCard([A, B, C]);
    click(R.open_cta);
    click(at(R.move_up_aria, 3));
    click(R.done_cta);
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect(trackEvent).not.toHaveBeenCalled();
  });

  it("never saves a removal she has not saved herself", async () => {
    renderCard([A, B, C, "https://cdn/d.jpg"]);
    click(`${I.remove_aria} 4`);
    click(R.open_cta);
    click(at(R.move_up_aria, 2));
    click(R.done_cta);
    await waitFor(() => expect(screen.queryByTestId("gallery-order")).toBeNull());
    expect(api.put).not.toHaveBeenCalled();
    click(I.save_cta);
    await waitFor(() => expect(api.put.mock.calls[0][1].images).toEqual([B, A, C]));
    await waitFor(() =>
      expect(trackEvent).toHaveBeenCalledWith("main_photo_changed", { how: "save", from_index: 1, photo_count: 3 }),
    );
  });

  it("«ביטול» puts back the order it opened with, an unsaved removal included", async () => {
    renderCard([A, B, C, "https://cdn/d.jpg"]);
    click(`${I.remove_aria} 1`);
    click(R.open_cta);
    click(at(R.move_down_aria, 1));
    expect(order()).toEqual([C, B, "https://cdn/d.jpg"]);
    click(I.cover.undo);
    expect(screen.queryByTestId("gallery-order")).toBeNull();
    expect(api.put).not.toHaveBeenCalled();
    click(R.open_cta);
    expect(order()).toEqual([B, C, "https://cdn/d.jpg"]);
  });

  it("a failed save can be left with «ביטול»", async () => {
    api.put.mockRejectedValueOnce(new Error("offline"));
    renderCard([A, B, C]);
    click(R.open_cta);
    click(at(R.move_down_aria, 1));
    click(R.done_cta);
    await screen.findByText(I.save_error);
    click(I.cover.undo);
    expect(screen.getByRole("button", { name: I.save_cta })).toBeDisabled();
    expect(screen.queryByText(I.save_error)).toBeNull();
  });

  it("stays open with the new order when the save fails, and saves on a second try", async () => {
    api.put.mockRejectedValueOnce(new Error("offline"));
    renderCard([A, B, C]);
    click(R.open_cta);
    click(at(R.move_down_aria, 1));
    click(R.done_cta);
    expect(await screen.findByText(I.save_error)).toBeInTheDocument();
    expect(order()).toEqual([B, A, C]);
    expect(trackEvent).not.toHaveBeenCalled();
    click(R.done_cta);
    await waitFor(() => expect(screen.queryByTestId("gallery-order")).toBeNull());
    expect(api.put.mock.calls[1][1].images).toEqual([B, A, C]);
  });

  it("keeps both copies of a photo that is in the gallery twice", () => {
    renderCard([A, A, B]);
    click(R.open_cta);
    click(at(R.move_up_aria, 3));
    expect(order()).toEqual([A, B, A]);
  });
});

describe("main_photo_changed from «הפיכה לתמונה ראשית»", () => {
  it("reports the tap, and the undo as its own change", async () => {
    renderCard([A, B, C]);
    click(`${I.cover.make_main} 3`);
    await waitFor(() => expect(showToast.success).toHaveBeenCalled());
    expect(trackEvent).toHaveBeenLastCalledWith("main_photo_changed", { how: "tap", from_index: 2, photo_count: 3 });
    await act(async () => showToast.success.mock.calls[0][1].action.onClick());
    expect(trackEvent).toHaveBeenLastCalledWith("main_photo_changed", { how: "undo", from_index: 1, photo_count: 3 });
  });

  it("reports nothing when the save is refused", async () => {
    api.put.mockRejectedValueOnce(new Error("offline"));
    renderCard([A, B, C]);
    click(`${I.cover.make_main} 2`);
    expect(await screen.findByText(I.save_error)).toBeInTheDocument();
    expect(trackEvent).not.toHaveBeenCalled();
  });
});
