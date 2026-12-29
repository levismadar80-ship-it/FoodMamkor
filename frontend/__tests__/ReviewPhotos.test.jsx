// MEH-3034: photos on a review — the form's picker and the published row.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ReviewPhotoPicker from "@/components/ReviewPhotoPicker";
import ReviewPhotoRow from "@/components/ReviewPhotoRow";
import AdminReviewPhotos from "@/components/admin/AdminReviewPhotos";

vi.mock("next-intl", () => ({
  useTranslations: () => (key, vals) => (vals?.name ? `${key}:${vals.name}` : key),
}));
const { apiMock } = vi.hoisted(() => ({ apiMock: { post: vi.fn(), put: vi.fn() } }));
vi.mock("@/lib/api", () => ({ default: apiMock }));
vi.mock("@/components/Lightbox", () => ({
  default: ({ images, startIndex }) => <div data-testid="lightbox">{`${startIndex}/${images.length}`}</div>,
}));

const URL_A = "https://res.cloudinary.com/demo/image/upload/v1/mehamakor/u/k/reviews/a.jpg";
const URL_B = "https://res.cloudinary.com/demo/image/upload/v1/mehamakor/u/k/reviews/b.jpg";
const URL_C = "https://res.cloudinary.com/demo/image/upload/v1/mehamakor/u/k/reviews/c.jpg";
const file = () => new File(["x"], "p.jpg", { type: "image/jpeg" });

beforeEach(() => {
  apiMock.post.mockReset();
  apiMock.put.mockReset();
});

describe("ReviewPhotoPicker", () => {
  it("0 photos: only the + tile; an upload goes to /upload/review-photo and adds its URL", async () => {
    const onChange = vi.fn();
    apiMock.post.mockResolvedValue({ data: { url: URL_A } });
    render(<ReviewPhotoPicker value={[]} onChange={onChange} />);
    expect(screen.queryAllByTestId("review-photo-remove")).toHaveLength(0);
    fireEvent.change(screen.getByTestId("review-photo-input"), { target: { files: [file()] } });
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    // An updater: applied to the list as it is when the upload ends.
    expect(onChange.mock.calls[0][0]([])).toEqual([URL_A]);
    expect(apiMock.post.mock.calls[0][0]).toBe("/upload/review-photo");
  });

  // MEH-4837: with "image/*" an iPhone may send a HEIC, which the server refuses.
  it("a review photo asks the phone for a JPEG; the request form is unchanged", () => {
    const { unmount } = render(<ReviewPhotoPicker value={[]} onChange={vi.fn()} />);
    expect(screen.getByTestId("review-photo-input").getAttribute("accept")).toBe("image/jpeg,image/png,image/webp");
    unmount();
    render(<ReviewPhotoPicker kind="request" value={[]} onChange={vi.fn()} />);
    expect(screen.getByTestId("review-photo-input").getAttribute("accept")).toBe("image/*");
  });

  it("a photo removed while another uploads stays removed", async () => {
    let finish = (/** @type {any} */ _v) => {};
    apiMock.post.mockReturnValue(new Promise((res) => { finish = res; }));
    const onChange = vi.fn();
    render(<ReviewPhotoPicker value={[URL_A]} onChange={onChange} />);
    fireEvent.change(screen.getByTestId("review-photo-input"), { target: { files: [file()] } });
    finish({ data: { url: URL_B } });
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    // The form removed URL_A meanwhile: the list then is [], not the [URL_A]
    // this render saw. The old closure gave [URL_A, URL_B] back.
    expect(onChange.mock.calls[0][0]([])).toEqual([URL_B]);
  });

  it("1 photo: its tile with a remove button, and the + tile still there", () => {
    const onChange = vi.fn();
    render(<ReviewPhotoPicker value={[URL_A]} onChange={onChange} />);
    expect(screen.getByTestId("review-photo-add")).toBeTruthy();
    fireEvent.click(screen.getByTestId("review-photo-remove"));
    expect(onChange).toHaveBeenCalledWith([]);
  });

  it("3 photos: the + tile is gone", () => {
    render(<ReviewPhotoPicker value={[URL_A, URL_B, URL_C]} onChange={vi.fn()} />);
    expect(screen.queryByTestId("review-photo-add")).toBeNull();
    expect(screen.getAllByTestId("review-photo-remove")).toHaveLength(3);
  });

  it("a refused photo shows the server's own words and adds nothing", async () => {
    const onChange = vi.fn();
    apiMock.post.mockRejectedValue({ response: { data: { detail: "אי אפשר לפרסם את התמונה הזו." } } });
    render(<ReviewPhotoPicker value={[]} onChange={onChange} />);
    fireEvent.change(screen.getByTestId("review-photo-input"), { target: { files: [file()] } });
    expect(await screen.findByText("אי אפשר לפרסם את התמונה הזו.")).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("holds the form while uploading (onBusy true, then false)", async () => {
    const onBusy = vi.fn();
    apiMock.post.mockResolvedValue({ data: { url: URL_A } });
    render(<ReviewPhotoPicker value={[]} onChange={vi.fn()} onBusy={onBusy} />);
    fireEvent.change(screen.getByTestId("review-photo-input"), { target: { files: [file()] } });
    await waitFor(() => expect(onBusy).toHaveBeenLastCalledWith(false));
    expect(onBusy).toHaveBeenCalledWith(true);
  });
});

describe("ReviewPhotoPicker closed mid-upload", () => {
  it("an upload that ends after the form closed adds nothing", async () => {
    let finish = (/** @type {any} */ _v) => {};
    apiMock.post.mockReturnValue(new Promise((res) => { finish = res; }));
    const onChange = vi.fn();
    const onBusy = vi.fn();
    const { unmount } = render(<ReviewPhotoPicker value={[]} onChange={onChange} onBusy={onBusy} />);
    fireEvent.change(screen.getByTestId("review-photo-input"), { target: { files: [file()] } });
    unmount();
    finish({ data: { url: URL_A } });
    await waitFor(() => expect(onBusy).toHaveBeenLastCalledWith(false));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("ReviewPhotoRow", () => {
  it("no photos: renders nothing", () => {
    const { container } = render(<ReviewPhotoRow photos={[]} authorName="רונית" />);
    expect(container.innerHTML).toBe("");
  });

  it("many photos: one tap opens the viewer at that photo", async () => {
    render(<ReviewPhotoRow photos={[URL_A, URL_B]} authorName="רונית" />);
    const tiles = screen.getAllByTestId("review-photo");
    expect(tiles).toHaveLength(2);
    expect(screen.queryByTestId("lightbox")).toBeNull();
    fireEvent.click(tiles[1]);
    expect((await screen.findByTestId("lightbox")).textContent).toBe("1/2");
    // Each button has its own name; the image inside is decorative.
    expect(tiles[0].getAttribute("aria-label")).toBe("photo_alt:רונית 1");
    expect(tiles[1].getAttribute("aria-label")).toBe("photo_alt:רונית 2");
    expect(tiles[0].querySelector("img")?.getAttribute("alt")).toBe("");
  });
});

describe("AdminReviewPhotos", () => {
  it("hides one photo through its own route and flips its button", async () => {
    apiMock.put.mockResolvedValue({ data: {} });
    render(<AdminReviewPhotos photos={[{ id: "p1", url: URL_A, is_hidden: false }]} />);
    fireEvent.click(screen.getByTestId("admin-review-photo-hide"));
    await screen.findByTestId("admin-review-photo-unhide");
    expect(apiMock.put).toHaveBeenCalledWith("/admin/review-photos/p1/hide");
  });

  it("no photos: renders nothing", () => {
    const { container } = render(<AdminReviewPhotos photos={[]} />);
    expect(container.innerHTML).toBe("");
  });
});
