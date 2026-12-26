/**
 * MEH-4817 — whatever goes wrong while checking a photo, the owner's own file
 * is what goes up. The canvas is faked; pixels are in photo-coach.test.js.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { checkPhotos } from "../lib/photo-coach-browser.js";

const W = 100;
const H = 80;
const file = (type = "image/jpeg", name = "a.png") => new File(["x"], name, { type });
/** Dim texture: something to improve. */
const dim = () => {
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  for (let p = 0; p < W * H; p++) data.fill([5, 47, 90][((p % W >> 2) + (p / W >> 2)) % 3], p * 4, p * 4 + 3);
  return { data, width: W, height: H };
};
const ctx = {
  fillRect: vi.fn(),
  drawImage: vi.fn(),
  getImageData: vi.fn(dim),
  createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4), width, height }),
  putImageData: vi.fn(),
};
const close = vi.fn();
let blob;

beforeEach(() => {
  blob = new Blob(["better"], { type: "image/jpeg" });
  ctx.getImageData.mockImplementation(dim);
  close.mockClear();
  vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: W, height: H, close })));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => ctx);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) => done(blob));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("checkPhotos", () => {
  it("returns a better JPEG beside the owner's file", async () => {
    const original = file("image/png");
    const [photo] = await checkPhotos([original]);
    expect(photo.file).toBe(original);
    expect(photo.improved).toMatchObject({ name: "a.jpg", type: "image/jpeg" });
    expect(photo.issues).toContain("light");
    expect(close).toHaveBeenCalled();
  });

  it.each([
    ["the browser cannot decode it", () => createImageBitmap.mockRejectedValue(new Error("decode"))],
    ["there is no canvas", () => HTMLCanvasElement.prototype.getContext.mockReturnValue(null)],
    ["reading pixels fails", () => ctx.getImageData.mockImplementation(() => { throw new Error("memory"); })],
    ["no JPEG comes out", () => { blob = null; }],
  ])("%s: the photo goes up unchecked", async (_, breakIt) => {
    breakIt();
    const original = file();
    expect(await checkPhotos([original])).toEqual([{ file: original, improved: null, issues: [] }]);
  });

  it("does not touch a GIF or a HEIC", async () => {
    const files = [file("image/gif"), file("image/heic")];
    expect((await checkPhotos(files)).map((p) => p.improved)).toEqual([null, null]);
    expect(createImageBitmap).not.toHaveBeenCalled();
  });
});
