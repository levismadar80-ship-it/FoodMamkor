/** The map's list takes a new origin one painted frame after the page (MEH-4467). */
import { describe, it, expect } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

import { useOriginAfterPaint } from "@/app/[locale]/map/state/useOriginAfterPaint";

const HAIFA = { lat: 32.79, lng: 34.98 };
const render = (s, o) => renderHook((p) => useOriginAfterPaint(p.s, p.o), { initialProps: { s, o } });

describe("useOriginAfterPaint", () => {
  it("holds the old order in the render that brings an origin, then takes both", async () => {
    const { result, rerender } = render("daily", null);
    rerender({ s: "nearest", o: HAIFA });
    expect(result.current).toEqual({ sort: "daily", origin: null });
    await waitFor(() => expect(result.current).toEqual({ sort: "nearest", origin: HAIFA }));
  });

  it("a change of the sort alone is taken at once, and is the order a later origin holds", () => {
    const { result, rerender } = render("daily", null);
    rerender({ s: "newest", o: null });
    expect(result.current).toEqual({ sort: "newest", origin: null });
    rerender({ s: "nearest", o: HAIFA });
    expect(result.current).toEqual({ sort: "newest", origin: null });
  });

  it("an origin that is there from the first render is not held", () => {
    expect(render("nearest", HAIFA).result.current).toEqual({ sort: "nearest", origin: HAIFA });
  });
});
