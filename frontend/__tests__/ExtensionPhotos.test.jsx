/**
 * MEH-4049 — the extension's photos on the admin «בית עסק חדש» form:
 * askForPhotos (the page ↔ admin-bridge.js handshake), cleanPhotos (only
 * JPEG data URLs, capped), and ExtensionPhotoPicker (waiting · none · many ×
 * picked / not; at most 3 reach the gallery uploader, in pick order).
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import { askForPhotos, cleanPhotos } from "@/lib/extension-import";
import ExtensionPhotoPicker from "@/components/admin/ExtensionPhotoPicker";

const IMP = he.admin.producers.new.import;
const JPEG = "data:image/jpeg;base64,/9j/4AAQ";

const wrap = (ui) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      {ui}
    </NextIntlClientProvider>,
  );

afterEach(() => vi.useRealTimers());

describe("cleanPhotos", () => {
  it("keeps JPEG data URLs only, at most 9", () => {
    expect(cleanPhotos("x")).toEqual([]);
    expect(cleanPhotos([JPEG, "https://evil/x.jpg", "data:image/svg+xml;base64,PHN2Zz4=", 7])).toEqual([JPEG]);
    expect(cleanPhotos(Array(12).fill(JPEG))).toHaveLength(9);
  });
});

describe("askForPhotos", () => {
  it("asks until the bridge answers for this key, then stops", async () => {
    const posted = [];
    const spy = vi.spyOn(window, "postMessage").mockImplementation((data) => posted.push(data));
    const got = vi.fn();
    askForPhotos(window, "k1", got);
    expect(posted[0]).toEqual({ type: "mehamakor-ext:want-photos", key: "k1" });
    const answer = (data) => window.dispatchEvent(new MessageEvent("message", { data, source: window, origin: window.location.origin }));
    answer({ type: "mehamakor-ext:photos", key: "other", photos: [JPEG] });
    answer({ type: "mehamakor-ext:photos", key: "k1", photos: [JPEG, "javascript:x"] });
    answer({ type: "mehamakor-ext:photos", key: "k1", photos: [JPEG, JPEG] });
    expect(got).toHaveBeenCalledTimes(1);
    expect(got).toHaveBeenCalledWith([JPEG], "");
    spy.mockRestore();
  });

  it("a message from another origin is ignored, and silence ends in []", () => {
    vi.useFakeTimers();
    const spy = vi.spyOn(window, "postMessage").mockImplementation(() => {});
    const got = vi.fn();
    askForPhotos(window, "k2", got);
    window.dispatchEvent(new MessageEvent("message", { data: { type: "mehamakor-ext:photos", key: "k2", photos: [JPEG] }, source: window, origin: "https://evil.example" }));
    expect(got).not.toHaveBeenCalled();
    vi.advanceTimersByTime(16_000);
    expect(got).toHaveBeenCalledWith([], "");
    spy.mockRestore();
  });
});

describe("askForPhotos — the profile picture (MEH-3611)", () => {
  it("hands over a JPEG logo, and drops one that is not a JPEG data URL", () => {
    const spy = vi.spyOn(window, "postMessage").mockImplementation(() => {});
    const answer = (data) => window.dispatchEvent(new MessageEvent("message", { data, source: window, origin: window.location.origin }));
    const good = vi.fn();
    askForPhotos(window, "k3", good);
    answer({ type: "mehamakor-ext:photos", key: "k3", photos: [], logo: JPEG });
    expect(good).toHaveBeenCalledWith([], JPEG);
    const bad = vi.fn();
    askForPhotos(window, "k4", bad);
    answer({ type: "mehamakor-ext:photos", key: "k4", photos: [JPEG], logo: "https://evil/x.jpg" });
    expect(bad).toHaveBeenCalledWith([JPEG], "");
    spy.mockRestore();
  });
});

describe("ExtensionPhotoPicker", () => {
  it("waiting: says so; none: draws nothing", () => {
    const { rerender, container } = wrap(<ExtensionPhotoPicker photos={null} source="אינסטגרם" upload={vi.fn()} busy={false} />);
    expect(screen.getByText(IMP.photos_waiting)).toBeTruthy();
    rerender(
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <ExtensionPhotoPicker photos={[]} source="אינסטגרם" upload={vi.fn()} busy={false} />
      </NextIntlClientProvider>,
    );
    expect(container.textContent).toBe("");
  });

  it("many: nothing picked → add is off; picks at most 3, uploaded in pick order", async () => {
    const upload = vi.fn().mockResolvedValue(undefined);
    wrap(<ExtensionPhotoPicker photos={Array(5).fill(JPEG)} source="אינסטגרם" upload={upload} busy={false} />);
    const add = screen.getByRole("button", { name: /הוספה לגלריה/ });
    expect(add.disabled).toBe(true);
    const box = (n) => screen.getByLabelText(IMP.photos_pick.replace("{n}", String(n)));
    fireEvent.click(box(4));
    fireEvent.click(box(1));
    fireEvent.click(box(2));
    expect(box(3).disabled).toBe(true);
    fireEvent.click(add);
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
    expect(upload.mock.calls[0][0].map((f) => f.name)).toEqual(["extension-4.jpg", "extension-1.jpg", "extension-2.jpg"]);
    await waitFor(() => expect(box(5).disabled).toBe(true));
  });
});
