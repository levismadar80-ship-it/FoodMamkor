import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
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
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));
const get = vi.fn();
vi.mock("@/lib/api", () => ({ default: { get: (...a) => get(...a) } }));

import GoogleDetailsCheck, { googleCheckKey } from "@/components/producer/GoogleDetailsCheck";
import { israelToday } from "@/lib/israel-date";

const linked = { id: 7, google_place_id: "ChIJabc" };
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
    window.localStorage.clear();
  });
  afterEach(cleanup);

  it("not linked: says so, links to the Google tool, asks Google nothing", () => {
    render(<GoogleDetailsCheck producer={{ id: 7 }} />);
    expect(screen.getByTestId("google-details")).toHaveAttribute("data-state", "not-linked");
    expect(screen.getByText(G.not_linked)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: G.connect })).toHaveAttribute("href", "/producer/dashboard/google-profile");
    expect(get).not.toHaveBeenCalled();
  });

  it("linked, no check today: checks, keeps only the verdicts, names what differs", async () => {
    get.mockResolvedValue(rows("same", "different", "missing"));
    render(<GoogleDetailsCheck producer={linked} />);
    await waitFor(() => expect(screen.getByTestId("google-details")).toHaveAttribute("data-state", "different"));
    expect(get).toHaveBeenCalledWith("/producers/me/google-profile/check");
    expect(screen.getByTestId("google-details-phone")).toHaveTextContent(`${GP.field_phone}: ${GP.verdict_different}`);
    expect(screen.getByTestId("google-details-website")).toHaveTextContent(GP.verdict_missing);
    expect(screen.queryByTestId("google-details-name")).not.toBeInTheDocument();
    const kept = JSON.parse(window.localStorage.getItem(googleCheckKey(7)));
    expect(kept).toEqual({ day: israelToday(), verdicts: { name: "same", phone: "different", website: "missing" } });
    expect(JSON.stringify(kept)).not.toMatch(/ב|"2"|"y"/);
  });

  it("checked today already: no second call, the saved answer shows", () => {
    window.localStorage.setItem(
      googleCheckKey(7),
      JSON.stringify({ day: israelToday(), verdicts: { name: "same", phone: "same", website: "same" } }),
    );
    render(<GoogleDetailsCheck producer={linked} />);
    expect(screen.getByTestId("google-details")).toHaveAttribute("data-state", "same");
    expect(screen.getByText(G.all_same)).toBeInTheDocument();
    expect(get).not.toHaveBeenCalled();
  });

  it("a check from yesterday is checked again", async () => {
    window.localStorage.setItem(
      googleCheckKey(7),
      JSON.stringify({ day: "2000-01-01", verdicts: { name: "different", phone: "same", website: "same" } }),
    );
    get.mockResolvedValue(rows("same", "same", "same"));
    render(<GoogleDetailsCheck producer={linked} />);
    await waitFor(() => expect(screen.getByTestId("google-details")).toHaveAttribute("data-state", "same"));
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("Google unavailable: no verdict, only the link to the tool", async () => {
    get.mockRejectedValue(new Error("503"));
    render(<GoogleDetailsCheck producer={linked} />);
    await waitFor(() => expect(get).toHaveBeenCalled());
    expect(screen.getByTestId("google-details")).toHaveAttribute("data-state", "pending");
    expect(screen.getByRole("link", { name: G.open_check })).toBeInTheDocument();
    expect(screen.queryByText(G.all_same)).not.toBeInTheDocument();
  });
});
