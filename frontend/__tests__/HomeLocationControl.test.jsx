import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import HomeLocationControl from "@/app/[locale]/home/HomeLocationControl";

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
// this component only renders labels and forwards clicks.

vi.mock("next-intl", () => ({
  useTranslations: (ns) => (k, v) => `${ns}.${k}${v ? `:${JSON.stringify(v)}` : ""}`,
}));

const base = { onNearMe: vi.fn(), onCity: vi.fn() };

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
    render(<HomeLocationControl {...base} cityActive="חיפה" userCity="חיפה" />);
    const btn = screen.getByTestId("home-location-city");
    expect(btn).toHaveAttribute("data-active");
    expect(btn).toHaveAttribute("aria-haspopup", "dialog");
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
