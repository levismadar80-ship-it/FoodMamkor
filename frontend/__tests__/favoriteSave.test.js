/**
 * MEH-4467 — the one save behind every heart. The buttons' own tests cover
 * what each says; these cover what they share.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import api from "@/lib/api";
import { isFavorited, resetFavoritesCache } from "@/lib/favorites-cache";
import { isSaved, resetSavedCache } from "@/lib/saved-cache";
import { setFavorite, setSavedItem, takeFirstSaveHint } from "@/lib/favorite-save";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));

const refusal = (status) => Object.assign(new Error("refused"), { response: { status } });

const KINDS = [
  ["a business", (next, heart) => setFavorite(7, next, heart), () => isFavorited(7), "/users/me/favorites/7"],
  ["a recipe", (next, heart) => setSavedItem("recipe", 7, next, heart), () => isSaved("recipe", 7), "/users/me/saved/recipe/7"],
];

beforeEach(() => {
  vi.clearAllMocks();
  api.post.mockResolvedValue({});
  api.delete.mockResolvedValue({});
  resetFavoritesCache();
  resetSavedCache();
  localStorage.clear();
});
afterEach(() => vi.restoreAllMocks());

describe.each(KINDS)("%s", (_name, save, inList, path) => {
  it("fills the heart and the shared list before the server answers", async () => {
    let answer;
    api.post.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const heart = vi.fn();
    const saving = save(true, heart);
    expect(heart).toHaveBeenLastCalledWith(true);
    expect(inList()).toBe(true);
    expect(api.post).toHaveBeenCalledWith(path);
    answer({});
    expect(await saving).toBe("done");
  });

  it("takes the heart back when the save is refused, a 404 included", async () => {
    for (const status of [500, 404]) {
      api.post.mockRejectedValueOnce(refusal(status));
      const heart = vi.fn();
      expect(await save(true, heart)).toBe("failed");
      expect(heart).toHaveBeenLastCalledWith(false);
      expect(inList()).toBe(false);
    }
  });

  it("a removal the server no longer had keeps the heart empty; any other refusal fills it again", async () => {
    await save(true, vi.fn());
    api.delete.mockRejectedValueOnce(refusal(500));
    const heart = vi.fn();
    expect(await save(false, heart)).toBe("failed");
    expect(heart).toHaveBeenLastCalledWith(true);
    expect(inList()).toBe(true);

    api.delete.mockRejectedValueOnce(refusal(404));
    expect(await save(false, heart)).toBe("gone");
    expect(heart).toHaveBeenLastCalledWith(false);
    expect(inList()).toBe(false);
    expect(api.delete).toHaveBeenCalledWith(path);
  });
});

describe("takeFirstSaveHint", () => {
  it("is true once per browser", () => {
    expect(takeFirstSaveHint()).toBe(true);
    expect(takeFirstSaveHint()).toBe(false);
  });

  it("blocked storage is a plain «no», never a throw", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    expect(takeFirstSaveHint()).toBe(false);
  });
});
