import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { StrictMode } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import he from "../messages/he.json";

// MEH-4463 (15/12): the Google line under the customer questions. A linked
// profile is checked by itself at most once a day per browser; only our own
// verdicts are kept, never what Google says.

const G = he.dashboard.producer.questions.google;
const GP = he.google_profile;
vi.mock("next-intl", () => ({
  useTranslations: (ns) => (key) => {
    const v = [...ns.split("."), ...key.split(".")].reduce((o, k) => o?.[k], he);
    return typeof v === "string" ? v : key;
  },
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => React.createElement("a", { href, ...rest }, children),
}));
const get = vi.fn();
const statusGet = vi.fn();
vi.mock("@/lib/api", () => ({ default: {
  get: (...args) => args[0] === "/producers/me/google-profile" ? statusGet(...args) : get(...args),
} }));

import GoogleDetailsCheck, { googleCheckKey, saveGoogleCheck } from "@/components/producer/GoogleDetailsCheck";
import { israelToday } from "@/lib/israel-date";

const linked = { id: 7, google_place_id: "ChIJabc" };
const KEY = googleCheckKey("ChIJabc");
// eslint-disable-next-line no-restricted-syntax -- Read the test fixture from storage.
const stored = () => JSON.parse(globalThis.localStorage.getItem(KEY));
const rows = (name, phone, website) => ({
  data: {
    rows: [
      { field: "name", ours: "א", google: "ב", verdict: name },
      { field: "phone", ours: "1", google: "2", verdict: phone },
      { field: "website", ours: "x", google: "y", verdict: website },
    ],
    hours_google: [],
  },
});

describe("GoogleDetailsCheck", () => {
  beforeEach(() => {
    get.mockReset();
    statusGet.mockReset();
    statusGet.mockResolvedValue({ data: { available: true, google_place_id: linked.google_place_id } });
    globalThis.localStorage.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("not linked: says so, links to the Google tool, asks Google nothing", () => {
    render(<GoogleDetailsCheck producer={{ id: 7 }} />);
    expect(screen.getByTestId("google-details")).toHaveAttribute("data-state", "not-linked");
    expect(screen.getByText(G.not_linked)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: G.connect })).toHaveAttribute("href", "/producer/dashboard/google-profile");
    expect(get).not.toHaveBeenCalled();
    expect(statusGet).not.toHaveBeenCalled();
  });

  it("linked, no check today: checks, keeps only the verdicts, names what differs", async () => {
    get.mockResolvedValue(rows("same", "different", "missing"));
    render(<GoogleDetailsCheck producer={linked} />);
    await waitFor(() => expect(screen.getByTestId("google-details")).toHaveAttribute("data-state", "different"));
    expect(statusGet).toHaveBeenCalledWith("/producers/me/google-profile");
    expect(get).toHaveBeenCalledWith("/producers/me/google-profile/check");
    expect(screen.getByTestId("google-details-phone")).toHaveTextContent(`${GP.field_phone}: ${GP.verdict_different}`);
    expect(screen.getByTestId("google-details-website")).toHaveTextContent(GP.verdict_missing);
    expect(screen.queryByTestId("google-details-name")).not.toBeInTheDocument();
    const kept = stored();
    // eslint-disable-next-line no-restricted-syntax -- Compare against the test fixture's current Israel day.
    expect(kept).toEqual({ day: israelToday(), verdicts: { name: "same", phone: "different", website: "missing" } });
    expect(JSON.stringify(kept)).not.toMatch(/ב|"2"|"y"/);
  });

  it("checked today already: no second call, the saved answer shows", () => {
    globalThis.localStorage.setItem(
      KEY,
      // eslint-disable-next-line no-restricted-syntax -- Fixture uses the current Israel day.
      JSON.stringify({ day: israelToday(), verdicts: { name: "same", phone: "same", website: "same" } }),
    );
    render(<GoogleDetailsCheck producer={linked} />);
    expect(screen.getByTestId("google-details")).toHaveAttribute("data-state", "same");
    expect(screen.getByText(G.all_same)).toBeInTheDocument();
    expect(get).not.toHaveBeenCalled();
    expect(statusGet).not.toHaveBeenCalled();
  });

  it("a check from yesterday is checked again", async () => {
    globalThis.localStorage.setItem(
      KEY,
      JSON.stringify({ day: "2000-01-01", verdicts: { name: "different", phone: "same", website: "same" } }),
    );
    get.mockResolvedValue(rows("same", "same", "same"));
    render(<GoogleDetailsCheck producer={linked} />);
    await waitFor(() => expect(screen.getByTestId("google-details")).toHaveAttribute("data-state", "same"));
    expect(get).toHaveBeenCalledTimes(1);
  });

  it.each([
    { available: false, google_place_id: linked.google_place_id },
    { available: true, google_place_id: "ChIJother" },
  ])("unavailable or changed server status: no Places call or verdict (%j)", async (status) => {
    statusGet.mockResolvedValue({ data: status });
    render(<GoogleDetailsCheck producer={linked} />);
    await waitFor(() => expect(stored()?.failedAt).toEqual(expect.any(Number)));
    expect(get).not.toHaveBeenCalled();
    expect(stored().verdicts).toBeUndefined();
    expect(screen.getByRole("link", { name: G.open_check })).toBeInTheDocument();
    expect(screen.queryByText(G.all_same)).not.toBeInTheDocument();
  });

  it("availability failure is retried after an hour, not on immediate remount", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-15T09:00:00+02:00"));
    statusGet.mockResolvedValue({ data: { available: false, google_place_id: linked.google_place_id } });
    const { unmount: unmountUnavailable } = render(<GoogleDetailsCheck producer={linked} />);
    await waitFor(() => expect(stored()?.failedAt).toEqual(expect.any(Number)));
    unmountUnavailable();
    vi.setSystemTime(new Date("2026-12-15T09:30:00+02:00"));
    const { unmount: unmountWaiting } = render(<GoogleDetailsCheck producer={linked} />);
    expect(statusGet).toHaveBeenCalledTimes(1);
    expect(get).not.toHaveBeenCalled();
    unmountWaiting();
    vi.setSystemTime(new Date("2026-12-15T10:05:00+02:00"));
    statusGet.mockResolvedValue({ data: { available: true, google_place_id: linked.google_place_id } });
    get.mockResolvedValue(rows("same", "same", "same"));
    render(<GoogleDetailsCheck producer={linked} />);
    await waitFor(() => expect(screen.getByTestId("google-details")).toHaveAttribute("data-state", "same"));
    expect(statusGet).toHaveBeenCalledTimes(2);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("failed status read: no Places call or verdict", async () => {
    statusGet.mockRejectedValue(new Error("503"));
    render(<GoogleDetailsCheck producer={linked} />);
    await waitFor(() => expect(stored()?.failedAt).toEqual(expect.any(Number)));
    expect(get).not.toHaveBeenCalled();
    expect(stored().verdicts).toBeUndefined();
  });

  it("live Google unavailable: no verdict, only the link to the tool", async () => {
    get.mockRejectedValue(new Error("503"));
    render(<GoogleDetailsCheck producer={linked} />);
    await waitFor(() => expect(get).toHaveBeenCalled());
    expect(screen.getByTestId("google-details")).toHaveAttribute("data-state", "pending");
    expect(screen.getByRole("link", { name: G.open_check })).toBeInTheDocument();
    expect(screen.queryByText(G.all_same)).not.toBeInTheDocument();
  });

  it("a failed check is kept, not asked again within the hour, asked again after it", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-15T09:00:00+02:00"));
    get.mockRejectedValue(Object.assign(new Error("429"), { response: { status: 429 } }));
    const { unmount: unmountFirst } = render(<GoogleDetailsCheck producer={linked} />);
    await waitFor(() => expect(stored()?.failedAt).toEqual(expect.any(Number)));
    unmountFirst();
    vi.setSystemTime(new Date("2026-12-15T09:30:00+02:00"));
    const { unmount: unmountSecond } = render(<GoogleDetailsCheck producer={linked} />);
    expect(get).toHaveBeenCalledTimes(1);
    unmountSecond();
    get.mockResolvedValue(rows("same", "same", "same"));
    vi.setSystemTime(new Date("2026-12-15T10:05:00+02:00"));
    render(<GoogleDetailsCheck producer={linked} />);
    await waitFor(() => expect(screen.getByTestId("google-details")).toHaveAttribute("data-state", "same"));
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("an answer missing a field or with an unknown verdict is a failure, never «זהה»", async () => {
    get.mockResolvedValue({ data: { rows: [{ field: "name", verdict: "same" }, { field: "phone", verdict: "weird" }] } });
    render(<GoogleDetailsCheck producer={linked} />);
    await waitFor(() => expect(stored()?.failedAt).toEqual(expect.any(Number)));
    expect(stored().verdicts).toBeUndefined();
    expect(screen.getByTestId("google-details")).toHaveAttribute("data-state", "pending");
    expect(screen.queryByText(G.all_same)).not.toBeInTheDocument();
  });

  it("the owner leaves before Google answers: the answer is still kept", async () => {
    let answer;
    get.mockReturnValue(new Promise((r) => { answer = r; }));
    const view = render(<GoogleDetailsCheck producer={linked} />);
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    view.unmount();
    answer(rows("same", "different", "same"));
    await waitFor(() => expect(stored()?.verdicts).toEqual({ name: "same", phone: "different", website: "same" }));
  });

  it("strict mode and two lines on one screen ask Google once", async () => {
    get.mockResolvedValue(rows("same", "same", "same"));
    render(
      <StrictMode>
        <GoogleDetailsCheck producer={linked} />
        <GoogleDetailsCheck producer={linked} quiet />
      </StrictMode>,
    );
    await waitFor(() => expect(screen.getByTestId("google-details")).toHaveAttribute("data-state", "same"));
    expect(get).toHaveBeenCalledTimes(1);
    expect(statusGet).toHaveBeenCalledTimes(1);
  });

  it("another place linked since: yesterday's verdict for the old place is not shown", () => {
    // eslint-disable-next-line no-restricted-syntax -- Test-only storage and clock fixtures.
    globalThis.localStorage.setItem(googleCheckKey("ChIJold"), JSON.stringify({ day: israelToday(), verdicts: { name: "different", phone: "same", website: "same" } }));
    get.mockReturnValue(new Promise(() => {}));
    render(<GoogleDetailsCheck producer={linked} />);
    expect(screen.getByTestId("google-details")).toHaveAttribute("data-state", "pending");
  });

  it("quiet: nothing when all is the same or not linked, the difference when there is one", () => {
    saveGoogleCheck("ChIJabc", { name: "same", phone: "same", website: "same" });
    const { unmount: unmountSame, container: containerSame } = render(<GoogleDetailsCheck producer={linked} quiet />);
    expect(containerSame).toBeEmptyDOMElement();
    unmountSame();
    const { unmount: unmountUnlinked, container: containerUnlinked } = render(<GoogleDetailsCheck producer={{ id: 7 }} quiet />);
    expect(containerUnlinked).toBeEmptyDOMElement();
    unmountUnlinked();
    saveGoogleCheck("ChIJabc", { name: "same", phone: "different", website: "same" });
    render(<GoogleDetailsCheck producer={linked} quiet />);
    expect(screen.getByTestId("google-details-phone")).toHaveTextContent(GP.verdict_different);
    expect(get).not.toHaveBeenCalled();
  });
});
