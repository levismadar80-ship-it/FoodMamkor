/**
 * Edit-tab chunk B — ImagesCard isolation tests.
 *
 * Renders the CARD directly under the real NextIntlClientProvider + he.json
 * (see EditTabCategoriesCard.test.jsx for why isolation, not the full page).
 * Covers upload-append, index-based remove (a duplicate URL must not delete
 * both), and save.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, createEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { ImagesCard } from "@/app/[locale]/producer/dashboard/edit/cards";
import { GALLERY_MAX } from "@/lib/business-text-limits";

// MEH-1306: cards.jsx now imports @/i18n/navigation (view-on-page link);
// mock it so createNavigation's next/navigation import never loads in jsdom.
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn() },
}));

const I = he.dashboard.producer.images;

function renderCard(images) {
  const onSave = vi.fn();
  const utils = render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <ImagesCard profile={{ images }} onSave={onSave} />
    </NextIntlClientProvider>,
  );
  return { onSave, ...utils };
}

beforeEach(() => {
  vi.clearAllMocks();
  api.put.mockResolvedValue({ data: {} });
  api.post.mockResolvedValue({ data: { url: "https://cdn/new.jpg" } });
});

describe("Edit-tab ImagesCard (isolation)", () => {
  it("appends an uploaded image to the grid", async () => {
    // Thumbnails use alt="" (decorative) → no "img" ARIA role; query the DOM.
    const { container } = renderCard(["https://cdn/a.jpg"]);
    expect(container.querySelectorAll("img")).toHaveLength(1);

    const input = container.querySelector('input[type="file"]');
    const file = new File(["x"], "b.png", { type: "image/png" });
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => expect(container.querySelectorAll("img")).toHaveLength(2));
    expect(api.post).toHaveBeenCalledWith("/upload/image", expect.anything());
  });

  // MEH-1099: drag-drop feeds the same uploadFiles → POST /upload/image path.
  it("uploads a dropped image file and filters out non-images", async () => {
    const { container } = renderCard(["https://cdn/a.jpg"]);
    const zone = screen.getByTestId("images-dropzone");

    // Drag-over flips to the drop-state label.
    fireEvent.dragOver(zone);
    expect(screen.getByText(I.drop_here)).toBeInTheDocument();

    // dragLeave onto a child node must NOT clear the drop state (flicker
    // guard) — only a true exit (relatedTarget outside the zone) clears it.
    // jsdom drops relatedTarget from drag-event init → set it explicitly.
    const leaveToChild = createEvent.dragLeave(zone);
    Object.defineProperty(leaveToChild, "relatedTarget", { value: zone.firstChild });
    fireEvent(zone, leaveToChild);
    expect(screen.getByText(I.drop_here)).toBeInTheDocument();
    const leaveOutside = createEvent.dragLeave(zone);
    Object.defineProperty(leaveOutside, "relatedTarget", { value: document.body });
    fireEvent(zone, leaveOutside);
    expect(screen.getByText(I.add_cta)).toBeInTheDocument();

    fireEvent.dragOver(zone);
    // Non-image drop → filtered silently, no upload call.
    fireEvent.drop(zone, {
      dataTransfer: { files: [new File(["%PDF"], "doc.pdf", { type: "application/pdf" })] },
    });
    expect(api.post).not.toHaveBeenCalled();

    // Image drop → uploads and joins the grid.
    fireEvent.dragOver(zone);
    fireEvent.drop(zone, {
      dataTransfer: { files: [new File(["x"], "drop.png", { type: "image/png" })] },
    });
    await waitFor(() => expect(container.querySelectorAll("img")).toHaveLength(2));
    expect(api.post).toHaveBeenCalledWith("/upload/image", expect.anything());
  });

  it("removes by index — a duplicate URL deletes only the clicked thumbnail", async () => {
    const { container } = renderCard(["https://cdn/dup.jpg", "https://cdn/dup.jpg"]);
    expect(container.querySelectorAll("img")).toHaveLength(2);

    fireEvent.click(screen.getByRole("button", { name: `${I.remove_aria} 1` }));
    expect(container.querySelectorAll("img")).toHaveLength(1);
  });

  // MEH-1236: uploading a photo auto-persists it (no manual Save click) so the
  // overview checklist reflects it immediately — kills the upload≠save trap.
  it("auto-saves the profile right after a successful upload", async () => {
    const { onSave, container } = renderCard(["https://cdn/a.jpg"]);
    const input = container.querySelector('input[type="file"]');
    const file = new File(["x"], "b.png", { type: "image/png" });
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith("/producers/me", {
        images: ["https://cdn/a.jpg", "https://cdn/new.jpg"],
        seen: expect.any(Object),
      }),
    );
    expect(onSave).toHaveBeenCalledWith({
      images: ["https://cdn/a.jpg", "https://cdn/new.jpg"],
    });
  });

  // MEH-4467 (R6): one of three photos fails; the two that went up are kept and saved.
  it("keeps and saves the photos that went up when one of several fails", async () => {
    api.post
      .mockResolvedValueOnce({ data: { url: "https://cdn/1.jpg" } })
      .mockRejectedValueOnce(Object.assign(new Error("x"), { response: { status: 500 } }))
      .mockResolvedValueOnce({ data: { url: "https://cdn/3.jpg" } });
    const { onSave } = renderCard(["https://cdn/a.jpg"]);
    const input = screen.getByLabelText(I.add_cta);
    const files = ["1", "2", "3"].map((n) => new File(["x"], `${n}.png`, { type: "image/png" }));
    fireEvent.change(input, { target: { files } });

    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ images: ["https://cdn/a.jpg", "https://cdn/1.jpg", "https://cdn/3.jpg"] }));
    expect(await screen.findByText(I.upload_error)).toBeInTheDocument();
  });

  // A removal must NOT auto-persist — the explicit Save intent guards against a
  // mis-click silently wiping a photo. api.put fires only on the Save click.
  it("does not auto-save on remove — only on the explicit Save click", async () => {
    renderCard(["https://cdn/a.jpg", "https://cdn/b.jpg"]);
    fireEvent.click(screen.getByRole("button", { name: `${I.remove_aria} 2` }));
    expect(api.put).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: I.save_cta }));
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith("/producers/me", {
        images: ["https://cdn/a.jpg"],
        seen: expect.any(Object),
      }),
    );
  });

  it("saves the current image list via PUT /producers/me", async () => {
    const { onSave } = renderCard(["https://cdn/a.jpg", "https://cdn/b.jpg"]);
    // Make the list dirty (remove one) so Save enables.
    fireEvent.click(screen.getByRole("button", { name: `${I.remove_aria} 2` }));
    fireEvent.click(screen.getByRole("button", { name: I.save_cta }));
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith("/producers/me", {
        images: ["https://cdn/a.jpg"],
        seen: expect.any(Object),
      }),
    );
    expect(onSave).toHaveBeenCalledWith({ images: ["https://cdn/a.jpg"] });
  });

  // MEH-2926: the auto-save after an upload said «נשמר» for 3 s inside a
  // disabled button, and owners missed it. Now a status line under the grid
  // says it and stays until the next change.
  it("an upload's auto-save shows a lasting «נשמר» line, cleared by the next change", async () => {
    const { container } = renderCard(["https://cdn/a.jpg"]);
    fireEvent.change(container.querySelector('input[type="file"]'), {
      target: { files: [new File(["x"], "b.png", { type: "image/png" })] },
    });
    const line = await screen.findByTestId("images-saved");
    expect(line).toHaveTextContent(I.saved);
    expect(line).toHaveAttribute("role", "status");
    await new Promise((r) => setTimeout(r, 3200));
    expect(screen.getByTestId("images-saved")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: `${I.remove_aria} 2` }));
    expect(screen.queryByTestId("images-saved")).toBeNull();
  }, 8000);

  it("a failed auto-save shows the error and no «נשמר»", async () => {
    api.put.mockRejectedValueOnce({ response: { status: 500 } });
    const { container } = renderCard(["https://cdn/a.jpg"]);
    fireEvent.change(container.querySelector('input[type="file"]'), {
      target: { files: [new File(["x"], "b.png", { type: "image/png" })] },
    });
    await screen.findByText(I.save_error);
    expect(screen.queryByTestId("images-saved")).toBeNull();
  });

  it("MEH-4467: a photo that was refused brings its reason into view (it stands below the ideas, off a phone's screen)", async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    api.post.mockRejectedValueOnce({ response: { status: 500 } });
    const { container } = renderCard(["https://cdn/a.jpg"]);
    fireEvent.change(container.querySelector('input[type="file"]'), {
      target: { files: [new File(["x"], "b.png", { type: "image/png" })] },
    });
    const line = await screen.findByText(I.upload_error);
    expect(scroll.mock.contexts).toContain(line.closest('[role="alert"]'));
    delete Element.prototype.scrollIntoView;
  });
});

// MEH-1352 / MEH-4229: one gallery cap (20) for every plan, surfaced as X/20.
const urls = (n) => Array.from({ length: n }, (_, i) => `https://cdn/${i}.jpg`);

describe("ImagesCard gallery cap UI (MEH-4229)", () => {
  it("the same file picked again is shown once: it gets the same address back (MEH-4225)", async () => {
    const [mine] = urls(1);
    api.post.mockResolvedValue({ data: { url: mine } });
    const { container } = renderCard([mine]);
    const files = [new File(["x"], "a.png", { type: "image/png" })];
    fireEvent.change(container.querySelector('input[type="file"]'), { target: { files } });
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/producers/me", expect.objectContaining({ images: [mine] })));
    expect(screen.getByTestId("images-cap-counter").textContent).toContain(`1/${GALLERY_MAX}`);
  });

  it("a multi-pick past the cap uploads only what fits (18 + 5 → 2)", async () => {
    let n = 0;
    api.post.mockImplementation(async () => ({ data: { url: `https://res.cloudinary.com/x/new-${n++}.jpg` } }));
    const { container } = renderCard(urls(GALLERY_MAX - 2));
    const files = Array.from({ length: 5 }, (_, i) => new File(["x"], `n${i}.png`, { type: "image/png" }));
    fireEvent.change(container.querySelector('input[type="file"]'), { target: { files } });
    await waitFor(() => expect(screen.getByTestId("images-cap-counter").textContent).toContain(`${GALLERY_MAX}/${GALLERY_MAX}`));
    expect(api.post).toHaveBeenCalledTimes(2);
  });

  it("shows the X/20 counter", () => {
    renderCard(urls(1));
    expect(screen.getByTestId("images-cap-counter").textContent).toContain(`1/${GALLERY_MAX}`);
  });

  it("a free-plan owner with 3 photos can still add one (red under the old cap of 3)", () => {
    const { container } = renderCard(urls(3));
    expect(screen.getByText(I.add_cta)).toBeInTheDocument();
    expect(container.querySelector('input[type="file"]')).not.toBeDisabled();
  });

  it("at 20/20 the zone reads full and the picker is disabled", () => {
    const { container } = renderCard(urls(GALLERY_MAX));
    expect(screen.getByText(I.zone_full)).toBeInTheDocument();
    expect(container.querySelector('input[type="file"]')).toBeDisabled();
  });

  it("a paid plan has the same cap and counter", () => {
    const { container } = render(
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <ImagesCard profile={{ images: urls(GALLERY_MAX), plan: "premium" }} onSave={vi.fn()} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByTestId("images-cap-counter").textContent).toContain(`${GALLERY_MAX}/${GALLERY_MAX}`);
    expect(container.querySelector('input[type="file"]')).toBeDisabled();
  });
});

// Owner guides (MEH-4039): under the three tips, a link to the full photo guide.
describe("Edit-tab ImagesCard — link to the photo guide", () => {
  it.each([[[]], [["https://cdn/a.jpg"]]])("with images %j → links the photo guide", (images) => {
    renderCard(images);
    const link = screen.getByTestId("images-photo-guide-link");
    expect(link).toHaveAttribute("href", "/about/for-businesses/guides/product-photography");
    expect(link).toHaveTextContent(I.guide_link);
  });
});
