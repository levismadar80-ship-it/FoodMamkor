import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { chromePathFromLocation, useHistoryChromePath } from "@/lib/use-history-chrome-path";

afterEach(() => window.history.replaceState({}, "", "/"));

describe("chrome history destination", () => {
  it.each([["/he", "/"], ["/en/producers/", "/producers"], ["/enrichment", "/enrichment"]])(
    "reads %s the same way as the localized router",
    (input, expected) => expect(chromePathFromLocation(input)).toBe(expected),
  );

  it("changes the chrome ahead of the router on Back and releases the override after commit", () => {
    window.history.replaceState({}, "", "/local-business");
    const { result, rerender } = renderHook(({ route }) => useHistoryChromePath(route), { initialProps: { route: "/local-business" } });
    expect(result.current).toBe("/local-business");
    act(() => {
      window.history.replaceState({}, "", "/he/?has_delivery=1");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(result.current).toBe("/");
    rerender({ route: "/" });
    expect(result.current).toBe("/");
    rerender({ route: "/local-business" });
    expect(result.current).toBe("/local-business");
  });
});
