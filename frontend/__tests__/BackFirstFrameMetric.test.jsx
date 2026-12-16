// MEH-4167: the mounted component sends each reading as `back_first_frame`
// with `{ ms }`, and stops listening when it unmounts.
import { describe, it, expect, vi } from "vitest";
import { render, cleanup } from "@testing-library/react";

vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
import { trackEvent } from "@/lib/analytics";
import BackFirstFrameMetric from "@/components/BackFirstFrameMetric";

describe("BackFirstFrameMetric", () => {
  it("sends back_first_frame with the ms of a Back, and nothing after unmount", () => {
    const frames = [];
    const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation((fn) => frames.push(fn));
    render(<BackFirstFrameMetric />);
    const pop = new PopStateEvent("popstate");
    window.dispatchEvent(pop);
    frames.shift()(pop.timeStamp + 250);
    expect(trackEvent).toHaveBeenCalledWith("back_first_frame", { ms: 250 });
    cleanup();
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(frames).toHaveLength(0);
    raf.mockRestore();
  });
});
