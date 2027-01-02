import { existsSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

// MEH-4467 (Sapir 29/12): the business picks one of our story designs for its
// own story. States: no photo (no choice, the first card) · a photo (the row,
// one picked) · a drawing in progress · a drawing that failed.

const drawing = vi.hoisted(() => ({ drawTaggedStory: vi.fn() }));
const sharing = vi.hoisted(() => ({ shareFile: vi.fn() }));
vi.mock("@/lib/share-link", async (original) => ({ ...(await original()), ...sharing }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next-intl", () => {
  const t = (key) => key;
  return { useTranslations: () => t };
});
vi.mock("@/components/admin/tagged-story-draw", async (original) => ({ ...(await original()), ...drawing }));

import StoryDesignPicker, { OWNER_DESIGNS } from "@/components/producer/StoryDesignPicker";
import { STORY_DESIGNS, STORY_DESIGN_AT } from "@/components/admin/tagged-story-draw";

const business = {
  id: "p1", slug: "bakery", name: "מאפיית טסט", city: "חיפה", instagram: "@test.bakery", vegan_scope: "unknown",
  images: ["https://example.com/bread.jpg"], categories: [{ name: "לחמים ואפייה" }],
};
const shownPicture = vi.fn();
const lastStory = () => drawing.drawTaggedStory.mock.lastCall[1];

beforeEach(() => {
  drawing.drawTaggedStory.mockReset().mockResolvedValue(true);
  sharing.shareFile.mockReset();
  shownPicture.mockReset();
  const noop = () => {};
  const ctx = new Proxy({}, { get: (_, key) => (key === "drawImage" ? shownPicture : key === "measureText" ? () => ({ width: 0 }) : key === "createLinearGradient" ? () => ({ addColorStop: noop }) : noop), set: () => true });
  HTMLCanvasElement.prototype.getContext = () => ctx;
});

describe("StoryDesignPicker", () => {
  it("offers every design with its small picture, and draws the first one", async () => {
    render(<StoryDesignPicker producer={business} />);
    expect(screen.getAllByRole("radio")).toHaveLength(OWNER_DESIGNS.length);
    expect(screen.getAllByRole("radio")[0]).toHaveAttribute("aria-checked", "true");
    await waitFor(() => expect(screen.getByTestId("story-card-share")).toBeEnabled());
    expect(drawing.drawTaggedStory.mock.lastCall[2]).toBe(STORY_DESIGN_AT[OWNER_DESIGNS[0]]);
    expect(lastStory()).toMatchObject({ name: business.name, handle: "test.bakery", kicker: "story_kicker", vegan: false });
  });

  it("has a picture file and a real drawing behind every id", () => {
    for (const id of OWNER_DESIGNS) expect(existsSync(join(process.cwd(), `public/story-designs/${id}.webp`)), id).toBe(true);
    const drawn = OWNER_DESIGNS.map((id) => STORY_DESIGN_AT[id]);
    expect(new Set(drawn).size).toBe(OWNER_DESIGNS.length);
    expect(drawn.every((at) => at >= 0 && at < STORY_DESIGNS)).toBe(true);
  });

  it.each([
    ["a meat farm is not offered doodles of meat", {}, 0],
    ["a vegan business in the meat category is", { vegan_scope: "all" }, 1],
  ])("%s", async (_, fields, sketches) => {
    render(<StoryDesignPicker producer={{ ...business, categories: [{ name: "בשר" }], ...fields }} />);
    expect(document.querySelectorAll('img[src="/story-designs/sketch.webp"]')).toHaveLength(sketches);
    expect(screen.getAllByRole("radio")).toHaveLength(OWNER_DESIGNS.length - 1 + sketches);
    await waitFor(() => expect(screen.getByTestId("story-card-share")).toBeEnabled());
  });

  it("draws the picked design, and an earlier slow one never lands on it", async () => {
    /** @type {(ok: boolean) => void} */
    let endFirst = () => {};
    drawing.drawTaggedStory.mockImplementationOnce(() => new Promise((resolve) => { endFirst = resolve; }));
    render(<StoryDesignPicker producer={business} />);
    await waitFor(() => expect(drawing.drawTaggedStory).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getAllByRole("radio")[1]);
    await waitFor(() => expect(screen.getByTestId("story-card-download")).toBeEnabled());
    expect(drawing.drawTaggedStory.mock.lastCall[2]).toBe(STORY_DESIGN_AT[OWNER_DESIGNS[1]]);
    expect(shownPicture).toHaveBeenCalledTimes(1);
    await act(async () => {
      endFirst(true);
      await new Promise((done) => setTimeout(done));
    });
    expect(shownPicture).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("story-card-download")).toBeEnabled();
  });

  it("without a photo there is nothing to choose, and the first card is still offered", async () => {
    render(<StoryDesignPicker producer={{ ...business, images: [] }} />);
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("story-card-download")).toBeEnabled());
    expect(drawing.drawTaggedStory).not.toHaveBeenCalled();
  });

  it.each([
    ["the photo did not load", () => Promise.resolve(false)],
    ["the drawing threw", () => Promise.reject(new Error("no canvas"))],
  ])("a drawing that failed says so, keeps the buttons off, and can be tried again: %s", async (_, fail) => {
    drawing.drawTaggedStory.mockImplementationOnce(fail);
    render(<StoryDesignPicker producer={business} />);
    await screen.findByTestId("story-card-error");
    expect(screen.getByTestId("story-card-share")).toBeDisabled();
    fireEvent.click(screen.getByTestId("story-card-error-retry"));
    await waitFor(() => expect(screen.getByTestId("story-card-share")).toBeEnabled());
    expect(screen.queryByTestId("story-card-error")).not.toBeInTheDocument();
  });

  it("shares the picture with its caption, and downloads it only where files cannot be shared", async () => {
    HTMLCanvasElement.prototype.toBlob = (done) => done(new Blob(["x"], { type: "image/jpeg" }));
    HTMLCanvasElement.prototype.toDataURL = () => "data:image/jpeg;base64,eA==";
    const saved = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    sharing.shareFile.mockResolvedValueOnce("cancelled").mockResolvedValueOnce("unavailable");
    render(<StoryDesignPicker producer={business} />);
    const share = screen.getByTestId("story-card-share");
    await waitFor(() => expect(share).toBeEnabled());
    fireEvent.click(share);
    await waitFor(() => expect(sharing.shareFile).toHaveBeenCalledTimes(1));
    expect(sharing.shareFile.mock.lastCall[0].file.name).toBe("bakery-story-card.jpg");
    expect(sharing.shareFile.mock.lastCall[0].text).toContain("caption_link");
    expect(saved).not.toHaveBeenCalled();
    await waitFor(() => expect(share).toBeEnabled());
    fireEvent.click(share);
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    saved.mockRestore();
  });

  it("names each picture for a screen reader, and brings a picked one into its row without moving the page", async () => {
    const [page, scrolled] = [vi.fn(), vi.fn()];
    HTMLElement.prototype.scrollIntoView = page;
    HTMLElement.prototype.scrollBy = scrolled;
    // Pictures of 100px in a row of 300px: the fourth starts outside it.
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function () {
      const at = screen.getAllByRole("radio").indexOf(this);
      return at < 0 ? new DOMRect(0, 0, 300, 100) : new DOMRect(at * 100, 0, 100, 100);
    });
    render(<StoryDesignPicker producer={business} />);
    await waitFor(() => expect(screen.getByTestId("story-card-share")).toBeEnabled());
    for (const picture of screen.getAllByRole("radio")) expect(picture).toHaveAccessibleName("design_option");
    expect(scrolled).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole("radio")[3]);
    expect(scrolled).toHaveBeenCalledExactlyOnceWith({ left: 108 });
    expect(page).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId("story-card-share")).toBeEnabled());
    HTMLElement.prototype.getBoundingClientRect.mockRestore();
  });

  it.each([null, "", "linktr.ee/bakery"])("prints our name when there is no Instagram name to print (%s)", async (instagram) => {
    render(<StoryDesignPicker producer={{ ...business, instagram }} />);
    await waitFor(() => expect(drawing.drawTaggedStory).toHaveBeenCalled());
    expect(lastStory().handle).toMatch(/^mehamakor/);
  });

  it.each([
    [{ vegan_scope: "all" }, true],
    [{ vegan_scope: "unknown", short_description: "מטבח טבעוני" }, true],
    [{ vegan_scope: "some", short_description: "גם טבעוני" }, false],
  ])("a vegan business gets no animals: %o", async (fields, vegan) => {
    render(<StoryDesignPicker producer={{ ...business, ...fields }} />);
    await waitFor(() => expect(drawing.drawTaggedStory).toHaveBeenCalled());
    expect(lastStory().vegan).toBe(vegan);
  });
});
