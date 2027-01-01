// @vitest-environment jsdom
// MEH-4821 (31/12 sweep): the owner's review and story cards only downloaded,
// so an iPhone put them in Files with no way to Photos or a story. On a touch
// screen the file now goes to the share sheet; a mouse, or no sheet, downloads.
import { describe, it, expect, vi, afterEach } from "vitest";
import { saveCanvasImage } from "@/lib/canvas-image";

const canvas = () => /** @type {any} */ ({
  toBlob: (cb) => cb(new Blob(["x"], { type: "image/jpeg" })),
  toDataURL: () => "data:image/jpeg;base64,eA==",
});

function touch(coarse) {
  vi.stubGlobal("matchMedia", (q) => ({ matches: coarse && q === "(pointer: coarse)" }));
}

function sheet({ canShare }) {
  const share = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { ...navigator, share, canShare: () => canShare });
  return share;
}

function clicks() {
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  return click;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("saveCanvasImage", () => {
  it("a phone that can share files: the sheet gets the image, nothing downloads", async () => {
    touch(true);
    const share = sheet({ canShare: true });
    const click = clicks();
    expect(await saveCanvasImage(canvas(), { filename: "a-review-card.jpg" })).toBe("shared");
    expect(share).toHaveBeenCalledTimes(1);
    const file = share.mock.calls[0][0].files[0];
    expect(file.name).toBe("a-review-card.jpg");
    expect(file.type).toBe("image/jpeg");
    expect(click).not.toHaveBeenCalled();
  });

  it("a phone that cannot share files: it downloads", async () => {
    touch(true);
    const share = sheet({ canShare: false });
    const click = clicks();
    expect(await saveCanvasImage(canvas(), { filename: "a.jpg" })).toBe("downloaded");
    expect(share).not.toHaveBeenCalled();
    expect(click).toHaveBeenCalledTimes(1);
  });

  it("a computer with a mouse downloads even where a sheet exists", async () => {
    touch(false);
    const share = sheet({ canShare: true });
    const click = clicks();
    expect(await saveCanvasImage(canvas(), { filename: "a.jpg" })).toBe("downloaded");
    expect(share).not.toHaveBeenCalled();
    expect(click).toHaveBeenCalledTimes(1);
  });
});
