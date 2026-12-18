import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import SmoothScrollProvider from "@/components/SmoothScrollProvider";

const { failedDownload } = vi.hoisted(() => ({
  failedDownload: vi.fn(() => {
    const error = new Error("Failed to load chunk: synthetic Lenis download");
    error.name = "ChunkLoadError";
    throw error;
  }),
}));

// Dedicated file: the failure must not poison the success mock in the
// desktop/touch provider tests. With no import catch this is an unhandled
// rejection, which Vitest reports as a test run failure.
vi.mock("lenis", () => failedDownload());
vi.mock("@/lib/route-memory", () => ({ useTrackRouteLeaves: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("keeps the page on native scroll if the desktop Lenis download rejects", async () => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));
  const requestFrame = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(1);

  const { getByText } = render(
    <SmoothScrollProvider>
      <div>scroll content</div>
    </SmoothScrollProvider>,
  );
  await act(async () => { await vi.dynamicImportSettled(); });

  expect(failedDownload).toHaveBeenCalledOnce();
  expect(requestFrame).not.toHaveBeenCalled();
  const content = getByText("scroll content");
  expect(content).toBeInTheDocument();
  const wheel = new WheelEvent("wheel", { bubbles: true, cancelable: true });
  content.dispatchEvent(wheel);
  expect(wheel.defaultPrevented).toBe(false);
});
