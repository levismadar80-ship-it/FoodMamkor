// MEH-3064: lib/clipboard.js is the one place that writes to the clipboard.
// That no other file does is the ESLint rule structural/clipboard-owner
// (eslint-rules/structural.mjs, MEH-3531; its one disable is
// AdminDraftClaimActions' ClipboardItem write). This file tests the helper.
import { describe, it, expect, vi, afterEach } from "vitest";
import { copyText, copyOrThrow } from "@/lib/clipboard";

describe("copyText", () => {
  const setClipboard = (value) =>
    Object.defineProperty(navigator, "clipboard", { value, configurable: true });
  afterEach(() => {
    delete document.execCommand;
    setClipboard(undefined);
  });

  it("Clipboard API resolves → true", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard({ writeText });
    expect(await copyText("x")).toBe(true);
    expect(writeText).toHaveBeenCalledWith("x");
  });
  it("API refused → textarea fallback; its answer is the result", async () => {
    setClipboard({ writeText: vi.fn().mockRejectedValue(new Error("denied")) });
    document.execCommand = vi.fn().mockReturnValue(true);
    expect(await copyText("x")).toBe(true);
    document.execCommand = vi.fn().mockReturnValue(false);
    expect(await copyText("x")).toBe(false);
  });
  it("no API and a throwing fallback → false, never a throw, no textarea left behind", async () => {
    setClipboard(undefined);
    document.execCommand = vi.fn(() => {
      throw new Error("nope");
    });
    expect(await copyText("x")).toBe(false);
    expect(document.querySelectorAll("textarea")).toHaveLength(0);
  });
  it("copyOrThrow rejects exactly when copyText answers false", async () => {
    setClipboard({ writeText: vi.fn().mockResolvedValue(undefined) });
    await expect(copyOrThrow("x")).resolves.toBeUndefined();
    setClipboard(undefined);
    await expect(copyOrThrow("x")).rejects.toThrow("copy failed");
  });
});
