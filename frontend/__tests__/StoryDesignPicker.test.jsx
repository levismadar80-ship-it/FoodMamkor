import { existsSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

// MEH-4467 (Sapir 29/12): the business picks one of our story designs for its
// own story. States: no photo (no choice, the first card) · a photo (the row,
// one picked) · a drawing in progress · a drawing that failed.

const drawing = vi.hoisted(() => ({ drawTaggedStory: vi.fn() }));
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
const lastStory = () => drawing.drawTaggedStory.mock.lastCall[1];

beforeEach(() => {
  drawing.drawTaggedStory.mockReset().mockResolvedValue(true);
  const noop = () => {};
  const ctx = new Proxy({}, { get: (_, key) => (key === "measureText" ? () => ({ width: 0 }) : key === "createLinearGradient" ? () => ({ addColorStop: noop }) : noop), set: () => true });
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
    const drawn = OWNER_DESIGNS.slice(0, -1).map((id) => STORY_DESIGN_AT[id]);
    expect(new Set(drawn).size).toBe(OWNER_DESIGNS.length - 1);
    expect(drawn.every((at) => at >= 0 && at < STORY_DESIGNS)).toBe(true);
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
    endFirst(false);
    await Promise.resolve();
    expect(screen.queryByTestId("story-card-error")).not.toBeInTheDocument();
    expect(screen.getByTestId("story-card-download")).toBeEnabled();
  });

  it("without a photo there is nothing to choose, and the first card is still offered", async () => {
    render(<StoryDesignPicker producer={{ ...business, images: [] }} />);
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("story-card-download")).toBeEnabled());
    expect(drawing.drawTaggedStory).not.toHaveBeenCalled();
  });

  it("a drawing that failed says so, keeps the buttons off, and can be tried again", async () => {
    drawing.drawTaggedStory.mockResolvedValueOnce(false);
    render(<StoryDesignPicker producer={business} />);
    await screen.findByTestId("story-card-error");
    expect(screen.getByTestId("story-card-share")).toBeDisabled();
    fireEvent.click(screen.getByTestId("story-card-error-retry"));
    await waitFor(() => expect(screen.getByTestId("story-card-share")).toBeEnabled());
    expect(screen.queryByTestId("story-card-error")).not.toBeInTheDocument();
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
