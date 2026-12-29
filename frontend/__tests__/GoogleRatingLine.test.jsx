import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { SWRConfig } from "swr";
import GoogleRatingLine, { GoogleRatingChip } from "@/components/GoogleRatingLine";

// MEH-4050 — the Google Maps rating, made prominent: a bordered chip in the
// header and a bordered card at the top of the reviews area, fed by ONE
// request. Renders only on a 200 with a rating; 204 / error / no id → nothing.
// (Replaces MEH-1490's muted sentence and MEH-2581's scroll gate: the header
// needs the number at load.)

const apiMock = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null, loading: false }) }));

// Key-path passthrough — assert on i18n KEYS + interpolation, not copy. Rich
// messages render the `google` tag so the "Google Maps" word is asserted too.
vi.mock("next-intl", () => {
  const t = (ns) => {
    const fn = (key, vals) => (vals ? `${ns}.${key}:${JSON.stringify(vals)}` : `${ns}.${key}`);
    fn.rich = (key, vals) => {
      const { google, ...rest } = vals;
      return (
        <>
          {fn(key, Object.keys(rest).length ? rest : undefined)}
          {google()}
        </>
      );
    };
    return fn;
  };
  return { useTranslations: t, useLocale: () => "he" };
});
vi.mock("@/i18n/navigation", () => ({
  // eslint-disable-next-line design-system/no-html-anchor -- test stand-in for next-intl's Link
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));

const NS = "producer.detail.google_rating";
const ELIGIBLE = {
  status: 200,
  data: { rating: 4.5, user_rating_count: 610, google_maps_uri: "https://maps.google.com/?cid=42" },
};

function renderBoth(producerId = "p1") {
  return render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <div data-testid="header">
        <GoogleRatingChip producerId={producerId} />
      </div>
      <div data-testid="reviews">
        <GoogleRatingLine producerId={producerId} />
      </div>
    </SWRConfig>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("GoogleRatingChip + card (MEH-4050)", () => {
  it("header chip: stars, 4.5, count, 'Google Maps', link out in a new tab", async () => {
    apiMock.get.mockResolvedValue(ELIGIBLE);
    renderBoth();
    const chip = await screen.findByTestId("google-rating-chip");
    expect(chip).toHaveAttribute("href", "https://maps.google.com/?cid=42");
    expect(chip).toHaveAttribute("target", "_blank");
    expect(chip.getAttribute("rel")).toContain("noopener");
    expect(chip.textContent).toContain("4.5");
    expect(chip.textContent).toContain(`${NS}.chip_count:{"count":610}`);
    expect(chip.textContent).toContain("Google Maps");
    // 4.5 → four full stars + one half star.
    expect(chip.querySelectorAll('[data-testid="google-rating-half-star"]')).toHaveLength(1);
    // The half star keeps a gold outline: no pale star is left in 4.5.
    expect(chip.querySelectorAll('[data-testid="google-rating-stars"] .text-border')).toHaveLength(0);
    // The dot and the arrow are left out on a phone, where the arrow fell to a row of its own.
    expect([...chip.querySelectorAll(".max-sm\\:hidden")].map((el) => el.textContent.trim())).toEqual(["·", "‹"]);
  });

  it("reviews card: title, big number, count and the read-on-Google link", async () => {
    apiMock.get.mockResolvedValue(ELIGIBLE);
    renderBoth();
    const card = await screen.findByTestId("google-rating-card");
    expect(card.textContent).toContain(`${NS}.card_title`);
    expect(card.textContent).toContain("4.5");
    expect(card.textContent).toContain(`${NS}.card_count:{"count":610}`);
    const link = card.querySelector("a");
    expect(link).toHaveAttribute("href", "https://maps.google.com/?cid=42");
    expect(link.textContent).toContain("Google Maps");
  });

  it("header and card share ONE request (each is a billed Google call)", async () => {
    apiMock.get.mockResolvedValue(ELIGIBLE);
    renderBoth();
    await screen.findByTestId("google-rating-chip");
    await screen.findByTestId("google-rating-card");
    expect(apiMock.get).toHaveBeenCalledTimes(1);
    expect(apiMock.get.mock.calls[0][0]).toBe("/producers/p1/google-rating");
  });

  it("4.0 draws no half star; 4.3 rounds to 4.5 (nearest half)", async () => {
    apiMock.get.mockResolvedValue({ ...ELIGIBLE, data: { ...ELIGIBLE.data, rating: 4.0 } });
    const first = renderBoth("p-four");
    const chip = await screen.findByTestId("google-rating-chip");
    expect(chip.querySelectorAll('[data-testid="google-rating-half-star"]')).toHaveLength(0);
    expect(chip.textContent).toContain("4.0");
    first.unmount();

    apiMock.get.mockResolvedValue({ ...ELIGIBLE, data: { ...ELIGIBLE.data, rating: 4.3 } });
    renderBoth("p-three");
    const chip2 = await screen.findByTestId("google-rating-chip");
    expect(chip2.querySelectorAll('[data-testid="google-rating-half-star"]')).toHaveLength(1);
  });

  it("renders neither on a 204 (below 10 reviews / no key / API error)", async () => {
    apiMock.get.mockResolvedValue({ status: 204, data: "" });
    renderBoth();
    await waitFor(() => expect(apiMock.get).toHaveBeenCalled());
    expect(screen.getByTestId("header").textContent).toBe("");
    expect(screen.getByTestId("reviews").textContent).toBe("");
  });

  it("renders neither when the request rejects (404 / network)", async () => {
    apiMock.get.mockRejectedValue(new Error("Not Found"));
    renderBoth();
    await waitFor(() => expect(apiMock.get).toHaveBeenCalled());
    expect(screen.getByTestId("header").querySelector("a")).toBeNull();
    expect(screen.getByTestId("reviews").querySelector("section")).toBeNull();
  });

  it("does not fetch when producerId is missing", () => {
    renderBoth(null);
    expect(apiMock.get).not.toHaveBeenCalled();
  });
});

// MEH-4452: read after the paint, the card pushed the reviews and everything
// under them down (~110px on a phone). Its place is held while the request is
// out, as the header holds the chip's line.
describe("GoogleRatingLine — the card's place while the request is out (MEH-4452)", () => {
  it("pending: an unseen copy of the card holds its place; the answer replaces it", async () => {
    let answer;
    apiMock.get.mockReturnValue(new Promise((r) => { answer = r; }));
    renderBoth();
    const slot = screen.getByTestId("google-rating-card-slot");
    expect(slot.className).toContain("invisible");
    expect(slot.getAttribute("aria-hidden")).toBe("true");
    // no made-up rating in the held box
    expect(slot.textContent.trim()).toBe("");
    expect(screen.queryByTestId("google-rating-card")).toBeNull();
    answer(ELIGIBLE);
    expect(await screen.findByTestId("google-rating-card")).toBeInTheDocument();
    expect(screen.queryByTestId("google-rating-card-slot")).toBeNull();
  });

  it("204: the held place closes, nothing is shown", async () => {
    apiMock.get.mockResolvedValue({ status: 204, data: "" });
    renderBoth();
    await waitFor(() => expect(screen.queryByTestId("google-rating-card-slot")).toBeNull());
    expect(screen.queryByTestId("google-rating-card")).toBeNull();
  });
});
