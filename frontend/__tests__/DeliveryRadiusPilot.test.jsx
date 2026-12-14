import { NextIntlClientProvider } from "next-intl";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DeliveryRadiusPilot from "@/app/[locale]/producer/dashboard/edit/DeliveryRadiusPilot";
import he from "../messages/he.json";

const t = he.dashboard.producer.delivery_radius_pilot;
const { lat_label: lat, lng_label: lon } = he.settings.locations.form;
const labels = { lat, lon, accuracyMeters: t.accuracyMeters };
const origin = { lat: "0", lon: "0", accuracyMeters: "10" };

function show() {
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <DeliveryRadiusPilot />
    </NextIntlClientProvider>,
  );
}

function point(group, values) {
  const fields = within(screen.getByRole("group", { name: t[group] }));
  for (const [name, value] of Object.entries(values)) {
    fireEvent.change(fields.getByLabelText(labels[name]), { target: { value } });
  }
}

function open() {
  show();
  fireEvent.click(screen.getByRole("button", { name: t.heading }));
}

const originalGeo = Object.getOwnPropertyDescriptor(navigator, "geolocation");
let geo;

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_DELIVERY_RADIUS_PILOT_ENABLED", "true");
  geo = vi.fn();
  Object.defineProperty(navigator, "geolocation", {
    value: { getCurrentPosition: geo }, configurable: true,
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  if (originalGeo) Object.defineProperty(navigator, "geolocation", originalGeo);
  else delete navigator.geolocation;
});

describe("owner's opt-in delivery radius preview", () => {
  it("is hidden unless the flag is literally true, and collapsed when enabled", () => {
    vi.stubEnv("NEXT_PUBLIC_DELIVERY_RADIUS_PILOT_ENABLED", "");
    show();
    expect(screen.queryByRole("button", { name: t.heading })).not.toBeInTheDocument();
    vi.stubEnv("NEXT_PUBLIC_DELIVERY_RADIUS_PILOT_ENABLED", "true");
    show();
    expect(screen.getByRole("button", { name: t.heading })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("group", { name: t.anchor })).not.toBeInTheDocument();
    expect(geo).not.toHaveBeenCalled();
  });

  it("moves focus into the preview and returns it to the toggle when explicitly closed", () => {
    open();
    const heading = screen.getByRole("heading", { name: t.heading });
    expect(heading).toHaveFocus();
    const toggle = screen.getByRole("button", { name: t.close });
    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: t.heading })).toBe(toggle);
    expect(toggle).toHaveFocus();
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("heading", { name: t.heading })).toBeNull();
  });

  it("checks a typed point inside, outside and near the radius without requesting location", () => {
    open();
    point("anchor", origin);
    point("target", { ...origin, lon: "invalid" });
    expect(screen.getByRole("button", { name: t.test })).toBeDisabled();
    point("target", { ...origin, lon: "0,005" });
    fireEvent.click(screen.getByRole("button", { name: t.test }));
    expect(screen.getByRole("status")).toHaveTextContent(t.inside);
    fireEvent.change(screen.getByRole("slider"), { target: { value: "250" } });
    expect(screen.getByRole("status")).toHaveTextContent(t.outside);
    fireEvent.change(screen.getByRole("slider"), { target: { value: "500" } });
    expect(screen.getByRole("status")).toHaveTextContent(t.edge);
    expect(geo).not.toHaveBeenCalled();
  });

  it("shows an illustrative result with one click, no GPS, and never copies sample points to inputs", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: t.runDemo }));
    expect(screen.getByText(t.demoNotice)).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent(t.inside);
    expect(screen.getByRole("button", { name: t.locate })).toBeDisabled();
    expect(geo).not.toHaveBeenCalled();
    const anchor = within(screen.getByRole("group", { name: t.anchor }));
    expect(anchor.getByLabelText(labels.lat)).toHaveValue("");
    fireEvent.change(screen.getByRole("slider"), { target: { value: "250" } });
    expect(screen.getByRole("status")).toHaveTextContent(t.outside);
    point("anchor", origin);
    expect(screen.queryByText(t.demoNotice)).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("never assumes the public navigation point has measured accuracy", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: t.example }));
    point("target", { lat: "32.810", lon: "34.995", accuracyMeters: "10" });
    fireEvent.click(screen.getByRole("button", { name: t.test }));
    expect(screen.getByRole("status")).toHaveTextContent(t.unknown);
    expect(screen.queryByTestId("radius-test-point")).not.toBeInTheDocument();
  });

  it("requests GPS only after explicit action, discards it on close and ignores late callbacks", () => {
    open();
    point("anchor", origin);
    expect(geo).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: t.locate }));
    expect(geo).toHaveBeenCalledOnce();
    act(() => geo.mock.calls[0][0]({ coords: { latitude: 0, longitude: 0.005, accuracy: 10 } }));
    expect(screen.getByRole("status")).toHaveTextContent(t.located);
    expect(screen.getByRole("status")).toHaveTextContent(t.inside);
    expect(within(screen.getByRole("group", { name: t.target })).getByLabelText(labels.lon)).toHaveValue("");
    fireEvent.click(screen.getByRole("button", { name: t.locate }));
    fireEvent.click(screen.getByRole("button", { name: t.close }));
    act(() => geo.mock.calls[1][0]({ coords: { latitude: 0, longitude: 0.005, accuracy: 10 } }));
    fireEvent.click(screen.getByRole("button", { name: t.heading }));
    expect(screen.getByRole("button", { name: t.locate })).toBeDisabled();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("keeps typed point testing available when GPS permission is denied", () => {
    open();
    point("anchor", origin);
    fireEvent.click(screen.getByRole("button", { name: t.locate }));
    act(() => geo.mock.calls[0][1]({ code: 1 }));
    expect(screen.getByRole("status")).toHaveTextContent(t.denied);
    point("target", { ...origin, lon: "0.005", accuracyMeters: "0" });
    fireEvent.click(screen.getByRole("button", { name: t.test }));
    expect(screen.getByRole("status")).toHaveTextContent(t.unknown);
  });
});
