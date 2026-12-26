// @vitest-environment jsdom
/**
 * MEH-4467: a window whose code did not download says so, closes itself, and
 * the next press downloads it again. optionalChunk() alone left a dead button.
 */
import { Suspense, lazy, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import Button from "@/components/ui/Button";
import { WindowLoading, windowChunk } from "@/components/ui/window-chunk";
import { closeToast, getToasts } from "@/lib/toast";

vi.mock("next-intl", () => {
  const t = (key) => key;
  return { useTranslations: () => t };
});

const lost = () => Promise.reject(Object.assign(new Error("Failed to load chunk x.js"), { name: "ChunkLoadError" }));
const sheet = { default: ({ onClose, label }) => <div role="dialog" aria-label={label}><Button onClick={onClose}>close</Button></div> };

/** @param {() => Promise<any>} load */
function page(load) {
  const Sheet = lazy(windowChunk(load, "Sheet"));
  return function Page() {
    const [open, setOpen] = useState(false);
    return (
      <Suspense fallback={<WindowLoading />}>
        <Button onClick={() => setOpen(true)}>order</Button>
        {open && <Suspense fallback={<WindowLoading />}><Sheet label="הזמנה" onClose={() => setOpen(false)} /></Suspense>}
      </Suspense>
    );
  };
}

afterEach(() => {
  act(() => [...getToasts()].forEach((x) => closeToast(x.key)));
  vi.restoreAllMocks();
});

describe("windowChunk", () => {
  it("shows that it is working, then the window", async () => {
    let arrive;
    const Page = page(() => new Promise((r) => { arrive = r; }));
    render(<Page />);
    fireEvent.click(screen.getByText("order"));
    expect(await screen.findByTestId("window-loading")).toBeTruthy();
    await act(async () => arrive(sheet));
    expect(await screen.findByRole("dialog", { name: "הזמנה" })).toBeTruthy();
    expect(screen.queryByTestId("window-loading")).toBeNull();
  });

  it("no download: a message, the page stays, and the next press tries again", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const load = vi.fn(lost);
    const Page = page(load);
    render(<Page />);
    fireEvent.click(screen.getByText("order"));
    await waitFor(() => expect(getToasts().map((x) => x.type)).toEqual(["error"]));
    await waitFor(() => expect(screen.queryByTestId("window-loading")).toBeNull());
    expect(screen.queryByRole("dialog")).toBeNull();

    load.mockImplementation(() => Promise.resolve(sheet));
    fireEvent.click(screen.getByText("order"));
    expect(await screen.findByRole("dialog", { name: "הזמנה" })).toBeTruthy();
  });

  it("a module that loaded and threw is not hidden", async () => {
    await expect(windowChunk(() => Promise.reject(new TypeError("x is not a function")), "Sheet")()).rejects.toThrow("x is not a function");
  });
});
