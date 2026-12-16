import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import HomeLocationControl from "@/app/[locale]/home/HomeLocationControl";
import { useHomePage } from "@/lib/use-home-page";
import api from "@/lib/api";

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
  useUserCity: () => ({ city: saved.city, setCity: vi.fn() }),
}));
vi.mock("@/lib/recently-viewed", () => ({ getRecentlyViewedIds: () => [] }));
vi.mock("@/lib/friday-mode", () => ({ isFridayMode: () => false }));
vi.mock("@/lib/featured-producer", () => ({ selectFeaturedProducer: () => null }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(() => Promise.resolve({ data: [] })) } }));

const base = { onNearMe: vi.fn(), onCity: vi.fn(), onPickCity: vi.fn() };

describe("HomeLocationControl (MEH-3080)", () => {
  it("is one named group with the city button and near-me", () => {
    render(<HomeLocationControl {...base} />);
    const group = screen.getByRole("group", { name: "home.location.group_label" });
    expect(group).toContainElement(screen.getByTestId("home-location-city"));
    expect(group).toContainElement(screen.getByTestId("home-location-near-me"));
  });

  it("renders the generic city label when no user_city is saved, and forwards the click", () => {
    const onCity = vi.fn();
    render(<HomeLocationControl {...base} onCity={onCity} userCity={null} />);
    const btn = screen.getByTestId("home-location-city");
    expect(btn).toHaveTextContent("home.location.city");
    expect(btn.textContent).not.toContain("city_set");
    expect(btn).toHaveAttribute("aria-haspopup", "dialog");
    fireEvent.click(btn);
    expect(onCity).toHaveBeenCalledTimes(1);
  });

  it("renders the city label when user_city is saved; one tap applies it (no dialog)", () => {
    const onCity = vi.fn();
    render(<HomeLocationControl {...base} onCity={onCity} userCity="חיפה" />);
    const btn = screen.getByTestId("home-location-city");
    expect(btn).toHaveTextContent('home.location.city_set:{"city":"חיפה"}');
    expect(btn).not.toHaveAttribute("aria-haspopup");
    fireEvent.click(btn);
    expect(onCity).toHaveBeenCalledTimes(1);
  });

  it("marks the city filter in use, and then the tap changes it (dialog)", () => {
    const onCity = vi.fn();
    const onPickCity = vi.fn();
    render(<HomeLocationControl {...base} onCity={onCity} onPickCity={onPickCity} cityActive="חיפה" userCity="חיפה" />);
    const btn = screen.getByTestId("home-location-city");
    expect(btn).toHaveAttribute("data-active");
    expect(btn).toHaveAttribute("aria-haspopup", "dialog");
    fireEvent.click(btn);
    expect(onPickCity).toHaveBeenCalledTimes(1);
    expect(onCity).not.toHaveBeenCalled();
  });

  // The in-use state was a colour only (review of PR #6408, WCAG 1.4.1).
  it("says which control is in use with aria-pressed, not only with colour", () => {
    const { rerender } = render(<HomeLocationControl {...base} />);
    expect(screen.getByRole("button", { name: /home.location.city/, pressed: false })).toBeTruthy();
    expect(screen.getByRole("button", { name: "home.location.near_me", pressed: false })).toBeTruthy();
    rerender(<HomeLocationControl {...base} cityActive="חיפה" />);
    expect(screen.getByTestId("home-location-city")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("home-location-near-me")).toHaveAttribute("aria-pressed", "false");
    rerender(<HomeLocationControl {...base} geoActive />);
    expect(screen.getByTestId("home-location-city")).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "home.location.near_me", pressed: true })).toBeTruthy();
  });

  it("forwards near-me, and while it searches shows the searching label disabled", () => {
    const onNearMe = vi.fn();
    const { rerender } = render(<HomeLocationControl {...base} onNearMe={onNearMe} />);
    const btn = screen.getByTestId("home-location-near-me");
    expect(btn).toHaveTextContent("home.location.near_me");
    fireEvent.click(btn);
    expect(onNearMe).toHaveBeenCalledTimes(1);
    rerender(<HomeLocationControl {...base} onNearMe={onNearMe} geoLoading />);
    expect(screen.getByTestId("home-location-near-me")).toHaveTextContent("home.location.searching");
    expect(screen.getByTestId("home-location-near-me")).toBeDisabled();
  });

  it("keeps the MEH-1369 rule: neither control carries the primary fill", () => {
    render(<HomeLocationControl {...base} cityActive="חיפה" geoActive />);
    for (const id of ["home-location-city", "home-location-near-me"]) {
      const cls = screen.getByTestId(id).className;
      expect(cls, id).not.toContain("bg-action-primary");
      expect(cls, id).not.toMatch(/(^|\s)bg-primary(\s|$)/);
    }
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
        onNearMe={h.handleNearMe}
        onCity={h.handleDeliveryCta}
        onPickCity={() => h.setLocationModalOpen(true)}
      />
      <output data-testid="picker">{h.locationModalOpen ? "open" : "closed"}</output>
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
    expect(screen.getByTestId("home-location-city")).toHaveAttribute("aria-pressed", "false");
  });

  it("a saved city: the tap applies it to the list, no picker; the next tap opens the picker to change it", () => {
    saved.city = "חיפה";
    render(<Wired />);
    act(() => { fireEvent.click(screen.getByTestId("home-location-city")); });
    expect(screen.getByTestId("picker")).toHaveTextContent("closed");
    expect(cityCalls().at(-1)[1].params.delivery_city).toBe("חיפה");
    const btn = screen.getByTestId("home-location-city");
    expect(btn).toHaveAttribute("aria-pressed", "true");
    expect(btn).toHaveTextContent('home.location.city_set:{"city":"חיפה"}');
    const calls = cityCalls().length;
    act(() => { fireEvent.click(btn); });
    expect(screen.getByTestId("picker")).toHaveTextContent("open");
    expect(cityCalls(), "the second tap reads nothing").toHaveLength(calls);
  });
});
