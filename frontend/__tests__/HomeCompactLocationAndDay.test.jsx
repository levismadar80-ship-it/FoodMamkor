import { NextIntlClientProvider } from "next-intl";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import HomeLocationControl from "@/app/[locale]/home/HomeLocationControl";
import DiscoveryLocationFilters from "@/components/DiscoveryLocationFilters";
import he from "../messages/he.json";

vi.mock("@/components/CitySearch", () => ({
  default: ({ label, value, onChange, onSubmit }) => (
    <label>{label}<input value={value} onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => { if (e.key === "Enter") onSubmit(e.currentTarget.value); }} /></label>
  ),
}));

const wrap = (node) => <NextIntlClientProvider locale="he" messages={he}>{node}</NextIntlClientProvider>;

describe("compact home location options", () => {
  it("shows one location entrance, with a saved city not mistaken for an active filter", () => {
    const onPickCity = vi.fn();
    render(wrap(<HomeLocationControl userCity="זכרון יעקב" onPickCity={onPickCity} />));
    const button = screen.getByRole("button", { name: "איפה אתם? זכרון יעקב" });
    expect(button).not.toHaveTextContent("עיר שמורה");
    expect(button).toHaveAttribute("aria-haspopup", "dialog");
    expect(button).not.toHaveAttribute("data-active");
    expect(screen.getAllByRole("button")).toHaveLength(1);
    fireEvent.click(button);
    expect(onPickCity).toHaveBeenCalledOnce();
  });

  it("offers the city and an explicit near me, and asks no day (MEH-4074: «מתי?» does)", () => {
    const onSelectCity = vi.fn();
    const onNearMe = vi.fn(() => new Promise(() => {}));
    render(wrap(<DiscoveryLocationFilters city="" onSelectCity={onSelectCity} onNearMe={onNearMe} />));
    const cityInput = screen.getByRole("textbox", { name: he.home.location.city });
    expect(screen.queryByTestId("delivery-day-chip")).not.toBeInTheDocument();
    expect(onNearMe).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("home-delivery-near-me"));
    expect(onNearMe).toHaveBeenCalledOnce();
    fireEvent.change(cityInput, { target: { value: " חיפה " } });
    fireEvent.keyDown(cityInput, { key: "Enter" });
    expect(onSelectCity).toHaveBeenCalledWith("חיפה");
  });

  it("offers four shortcuts, including the saved city, and hides them once a city is set", () => {
    const onSelectCity = vi.fn();
    const view = (city) => wrap(<DiscoveryLocationFilters city={city} savedCity="זכרון יעקב" onSelectCity={onSelectCity} />);
    const { rerender } = render(view(""));
    const shortcuts = screen.getByTestId("home-city-shortcuts");
    expect(within(shortcuts).getAllByRole("button")).toHaveLength(4);
    fireEvent.click(screen.getByRole("button", { name: "זכרון יעקב" }));
    expect(onSelectCity).toHaveBeenCalledWith("זכרון יעקב");
    rerender(view("זכרון יעקב"));
    expect(screen.queryByTestId("home-city-shortcuts")).not.toBeInTheDocument();
  });

  it.each(["denied", "failed"])("keeps the city picker usable when GPS is %s", async (result) => {
    const onNearMeSuccess = vi.fn();
    render(wrap(<DiscoveryLocationFilters city="חיפה"
      onNearMe={vi.fn().mockResolvedValue(result)} onNearMeSuccess={onNearMeSuccess} />));
    fireEvent.click(screen.getByTestId("home-delivery-near-me"));
    await screen.findByText(he.modals.location[result === "denied" ? "geo_denied" : "geo_failure"]);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveFocus());
    expect(screen.getByRole("textbox")).toBeEnabled();
    expect(onNearMeSuccess).not.toHaveBeenCalled();
  });

  it("closes only on success and does not start a duplicate request", async () => {
    let finish;
    const onNearMe = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
    const onNearMeSuccess = vi.fn();
    render(wrap(<DiscoveryLocationFilters city=""
      onNearMe={onNearMe} onNearMeSuccess={onNearMeSuccess} />));
    const button = screen.getByTestId("home-delivery-near-me");
    fireEvent.click(button);
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(onNearMe).toHaveBeenCalledOnce();
    expect(onNearMeSuccess).not.toHaveBeenCalled();
    finish("ok");
    await waitFor(() => expect(onNearMeSuccess).toHaveBeenCalledOnce());
  });

  it("cancels a pending fix when the picker is dismissed", () => {
    const onNearMe = vi.fn(() => new Promise(() => {}));
    const { unmount } = render(wrap(<DiscoveryLocationFilters city="" onNearMe={onNearMe} />));
    fireEvent.click(screen.getByTestId("home-delivery-near-me"));
    const { signal } = onNearMe.mock.calls[0][0];
    expect(signal.aborted).toBe(false);
    unmount();
    expect(signal.aborted).toBe(true);
  });
});
