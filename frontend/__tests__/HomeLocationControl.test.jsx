import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act, renderHook } from "@testing-library/react";
import HomeLocationControl from "@/app/[locale]/home/HomeLocationControl";
import { useHomePage } from "@/lib/use-home-page";
import api from "@/lib/api";
import Pressable from "@/components/ui/Pressable";

// MEH-3080 (first screen): the home page asks where the visitor is in ONE
// place, the row above the businesses list. It replaced the hero's two chips
// («קרוב אליי», «משלוחים אליי», MEH-1643) and the timed LocationBanner. This
// file carries the old HomeHeroDeliveryCta intent over to that row:
//  A) no saved user_city -> generic city label; the click is forwarded (the
//     page opens the LocationModal)
//  B) saved user_city -> the label carries the city; the click is forwarded
//     (the page applies the delivery_city filter)
//  C) MEH-1369: no control here takes the primary fill.
// The routing itself lives in use-home-page (handleDeliveryCta, handleNearMe);
// the last block wires the row to that real hook, as HomeClient does, and
// checks what a tap does to the page.

vi.mock("next-intl", () => ({
  useTranslations: (ns) => (k, v) => `${ns}.${k}${v ? `:${JSON.stringify(v)}` : ""}`,
}));
// For the real useHomePage (the HomeDeliveryDayFilter.test.jsx set of stubs).
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));
const saved = vi.hoisted(() => ({ city: null }));
vi.mock("@/lib/use-user-city", () => ({
  useUserCity: () => ({ setCity: vi.fn() }),
  useUserCityInRender: () => saved.city,
}));
vi.mock("@/lib/recently-viewed", async (importOriginal) => ({
  ...(await importOriginal()), getRecentlyViewedIds: () => [] }));
vi.mock("@/lib/friday-mode", () => ({ isFridayMode: () => false }));
vi.mock("@/lib/featured-producer", () => ({ selectFeaturedProducer: () => null }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(() => Promise.resolve({ data: [] })) } }));

describe("HomeLocationControl — one location trigger", () => {
  it("has an accessible group and one non-primary dialog button", () => {
    const onPickCity = vi.fn();
    render(<HomeLocationControl onPickCity={onPickCity} />);
    const group = screen.getByRole("group", { name: "home.location.group_label" });
    const button = screen.getByTestId("home-location-city");
    expect(group).toContainElement(button);
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(button).toHaveTextContent("home.location.city");
    expect(button).toHaveAttribute("aria-haspopup", "dialog");
    expect(button.className).not.toContain("bg-action-primary");
    fireEvent.click(button);
    expect(onPickCity).toHaveBeenCalledOnce();
  });

  it("reports active city, near-me and loading through the same button", () => {
    const { rerender } = render(<HomeLocationControl cityActive="חיפה" onPickCity={() => {}} />);
    const button = screen.getByTestId("home-location-city");
    expect(button).toHaveAttribute("data-active");
    expect(button).toHaveTextContent('home.location.city_set:{"city":"חיפה"}');
    rerender(<HomeLocationControl geoActive onPickCity={() => {}} />);
    expect(button).toHaveTextContent("home.location.near_me");
    rerender(<HomeLocationControl geoLoading onPickCity={() => {}} />);
    expect(button).toHaveTextContent("home.location.searching");
  });
});

// What the tap does on the page: the row wired to the real useHomePage, the
// way HomeClient wires it (review of PR #6408: the tests above only saw a
// forwarded click).
function Wired() {
  const h = useHomePage();
  return (
    <>
      <HomeLocationControl
        geoActive={h.geoActive}
        cityActive={h.cityActive}
        userCity={h.userCity}
        onPickCity={() => h.setLocationModalOpen(true)}
      />
      <output data-testid="picker">{h.locationModalOpen ? "open" : "closed"}</output>
      {h.locationModalOpen && <Pressable type="button" onClick={() => h.handleCitySelected("חיפה", { scroll: false })}>בחרו חיפה</Pressable>}
    </>
  );
}
const cityCalls = () => api.get.mock.calls.filter(([path, o]) => path === "/producers" && o?.params?.delivery_city);

describe("HomeLocationControl — what the city tap does (useHomePage)", () => {
  beforeEach(() => {
    api.get.mockClear();
    window.sessionStorage.clear();
    window.localStorage.clear();
    window.history.replaceState(null, "", "/");
  });

  it("no saved city: the tap opens the city picker and filters nothing", () => {
    saved.city = null;
    render(<Wired />);
    expect(screen.getByTestId("picker")).toHaveTextContent("closed");
    act(() => { fireEvent.click(screen.getByTestId("home-location-city")); });
    expect(screen.getByTestId("picker")).toHaveTextContent("open");
    expect(cityCalls()).toHaveLength(0);
    expect(screen.getByTestId("home-location-city")).not.toHaveAttribute("data-active");
  });

  it("a saved city is not applied until explicitly chosen", () => {
    saved.city = "חיפה";
    render(<Wired />);
    const trigger = screen.getByTestId("home-location-city");
    expect(trigger).toHaveTextContent('home.location.city_set:{"city":"חיפה"}');
    fireEvent.click(trigger);
    expect(screen.getByTestId("picker")).toHaveTextContent("open");
    expect(cityCalls()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "בחרו חיפה" }));
    expect(cityCalls().at(-1)[1].params.delivery_city).toBe("חיפה");
    expect(trigger).toHaveAttribute("data-active");
  });
});

describe("Home location — fresh and cancellable GPS", () => {
  const installGPS = () => {
    const getCurrentPosition = vi.fn();
    Object.defineProperty(navigator, "geolocation", { configurable: true, value: { getCurrentPosition } });
    return getCurrentPosition;
  };

  it("does not replay a cached fix on load, and ignores late GPS after a city is selected", async () => {
    const getCurrentPosition = installGPS();
    api.get.mockClear();
    localStorage.setItem("user_location", JSON.stringify({ lat: 31.25, lng: 34.8 }));
    const { result, unmount } = renderHook(() => useHomePage());
    expect(getCurrentPosition).not.toHaveBeenCalled();
    const controller = new AbortController();
    let pending;
    act(() => { pending = result.current.handleNearMe({ signal: controller.signal }); });
    expect(getCurrentPosition).toHaveBeenCalledOnce();
    expect(getCurrentPosition.mock.calls[0][2]).toMatchObject({ maximumAge: 0, timeout: 10000 });
    await act(async () => {
      controller.abort();
      result.current.handleCitySelected("חיפה", { scroll: false });
      getCurrentPosition.mock.calls[0][0]({ coords: { latitude: 32.79, longitude: 34.99 } });
      await expect(pending).resolves.toBe("cancelled");
    });
    expect(result.current.cityActive).toBe("חיפה");
    expect(result.current.geoActive).toBe(false);
    expect(api.get.mock.calls.some(([, options]) => options?.params?.lat !== undefined)).toBe(false);
    unmount();
    localStorage.clear();
  });
});
