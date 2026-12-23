/**
 * MEH-3531 — lib/use-user-city.js hands out no city by default, and a pick made
 * while storage is blocked (private mode) still holds for this page load.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { readUserCity, useUserCity, useUserCityInRender } from "@/lib/use-user-city";

afterEach(() => {
  vi.restoreAllMocks();
  const { result } = renderHook(() => useUserCity());
  act(() => result.current.clearCity());
  localStorage.clear();
});

describe("saved city store", () => {
  it("useUserCity gives no city to paint", () => {
    localStorage.setItem("user_city", "חיפה");
    const { result } = renderHook(() => useUserCity());
    expect(Object.keys(result.current).sort()).toEqual(["clearCity", "setCity"]);
    expect(readUserCity()).toBe("חיפה");
  });

  it("the render reader is empty in the server's HTML and follows a pick in the browser", () => {
    localStorage.setItem("user_city", "חיפה");
    const Show = () => <p>{useUserCityInRender() ?? "-"}</p>;
    expect(renderToString(<Show />)).toBe("<p>-</p>");
    const { result } = renderHook(() => ({ city: useUserCityInRender(), ...useUserCity() }));
    expect(result.current.city).toBe("חיפה");
    act(() => result.current.setCity("רעננה"));
    expect(result.current.city).toBe("רעננה");
  });

  // MEH-3080: the next page of the visit paints this flag until it is ready.
  it("the first-frame flag follows a pick, and goes when the city is cleared", () => {
    const root = document.documentElement;
    const { result } = renderHook(() => useUserCity());
    act(() => result.current.setCity("רעננה"));
    expect(root).toHaveAttribute("data-saved-city");
    expect(root.style.getPropertyValue("--saved-city")).toBe('"רעננה"');
    act(() => result.current.clearCity());
    expect(root).not.toHaveAttribute("data-saved-city");
  });

  it("a pick with storage blocked is held, and clearing it lets go", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const { result } = renderHook(() => ({ city: useUserCityInRender(), ...useUserCity() }));
    act(() => result.current.setCity("רעננה"));
    expect(result.current.city).toBe("רעננה");
    expect(readUserCity()).toBe("רעננה");
    act(() => result.current.clearCity());
    expect(result.current.city).toBeNull();
  });

  it("a city another tab saved replaces a held pick", () => {
    const blocked = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const { result } = renderHook(() => ({ city: useUserCityInRender(), ...useUserCity() }));
    act(() => result.current.setCity("רעננה"));
    blocked.mockRestore();
    act(() => {
      localStorage.setItem("user_city", "חיפה");
      window.dispatchEvent(new StorageEvent("storage", { key: "user_city" }));
    });
    expect(result.current.city).toBe("חיפה");
    expect(readUserCity()).toBe("חיפה");
  });
});
