import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";

/**
 * MEH-2526 — on /favorites, every card's bell carries the visible label
 * «עדכונים», so the control that opens the alert settings says what it is.
 *
 * (0 / 1 / many cards) × (panel closed / panel open): the label count equals
 * the card count in every cell, and the bell's accessible name contains the
 * visible label (WCAG 2.5.3 label-in-name).
 */

vi.mock("next/navigation", () => {
  const router = { push: vi.fn(), replace: vi.fn() };
  return { useRouter: () => router };
});
// Stable identity: FavoritesClient's fetch effect depends on `user`.
const stableUser = { id: "u1" };
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: stableUser, loading: false }),
}));
// MEH-2560: /favorites also loads saved recipes / events / experiences. These
// tests are about the businesses, so that half answers "nothing saved" and
// stays off the api.get mock whose call order they assert.
vi.mock("@/app/[locale]/favorites/savedItems", async (importOriginal) => ({
  ...(await importOriginal()),
  loadSavedItems: () => Promise.resolve({ recipes: [], events: [], experiences: [] }),
}));
vi.mock("@/lib/saved-cache", () => ({
  ensureSavedLoaded: () => Promise.resolve(new Set()),
  isSaved: () => false,
  subscribeSaved: () => () => {},
}));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
vi.mock("@/lib/favorites-cache", () => ({
  ensureFavoritesLoaded: () => Promise.resolve(new Set()),
  isFavorited: () => true,
  subscribeFavorites: () => () => {},
}));
vi.mock("@/components/ProducerCard", () => ({
  default: ({ producer, startCornerControl }) => (
    <div data-testid="card" data-start-corner-control={String(Boolean(startCornerControl))}>
      {producer.name}
    </div>
  ),
}));
vi.mock("@/components/AlertPrefsPanel", () => ({
  default: () => <div data-testid="alert-panel" />,
}));
vi.mock("@/components/Breadcrumb", () => ({ default: () => <nav /> }));
// MEH-2560: the page now imports EventEntryRow (saved events), whose
// locale-aware Link pulls next-intl navigation in.
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));

import api from "@/lib/api";
import { contractRow } from "./helpers/contract-row";
import { expectBackCloses, screenWidth, standOnPage } from "./helpers/phone-back";
import { GetFavoritesUsersMeFavoritesGetResponseItem as FAV } from "@/lib/generated/api.zod";
import FavoritesClient from "@/app/[locale]/favorites/FavoritesClient";

const LABEL = "עדכונים";

const rows = (n) =>
  Array.from({ length: n }, (_, i) => {
    const id = `${i + 1}`.padStart(8, "0") + "-1111-4111-8111-111111111111";
    // MEH-1748: a contract-valid FavoriteOut row (the page parses the generated one).
    return {
      ...contractRow(FAV, { producer_id: id }),
      producer: contractRow(FAV._zod.def.shape.producer, { id, name: `עסק ${i + 1}` }),
    };
  });

const renderWith = async (n) => {
  api.get.mockResolvedValue({ data: rows(n) });
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <FavoritesClient />
    </NextIntlClientProvider>,
  );
  if (n === 0) {
    await screen.findByText(he.favorites.empty_all_title); // MEH-2560: nothing of any type
  } else {
    await waitFor(() => expect(screen.getAllByTestId("card")).toHaveLength(n));
  }
};

const bells = () => screen.queryAllByTestId("favorites-bell");

beforeEach(() => vi.clearAllMocks());

describe("MEH-2526 · favorites bell label", () => {
  it("copy: «עדכונים» with an English twin", () => {
    expect(he.favorites.bell_label).toBe(LABEL);
    expect(en.favorites.bell_label).not.toMatch(/[֐-׿]/);
  });

  it("0 cards → no bell, no label", async () => {
    await renderWith(0);
    expect(bells()).toHaveLength(0);
    expect(screen.queryByText(LABEL)).toBeNull();
  });

  it.each([1, 3])("%i card(s), panel closed → one labelled bell per card", async (n) => {
    await renderWith(n);
    expect(bells()).toHaveLength(n);
    bells().forEach((bell, i) =>
      expect(bell.getAttribute("aria-label")).toContain(`עסק ${i + 1}`),
    );
    for (const bell of bells()) {
      expect(within(bell).getByText(LABEL)).toBeInTheDocument();
      expect(bell).toHaveAttribute("aria-expanded", "false");
      // Label-in-name: the accessible name starts with the visible label, and
      // carries the business name so several bells are told apart.
      expect(bell.getAttribute("aria-label")).toMatch(new RegExp(`^${LABEL}`));
    }
  });

  // MEH-2535: a business whose name is empty gets the label alone — no trailing «—».
  it("1 card whose name is empty → the accessible name is the label alone", async () => {
    const [row] = rows(1);
    row.producer.name = "";
    api.get.mockResolvedValue({ data: [row] });
    render(
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <FavoritesClient />
      </NextIntlClientProvider>,
    );
    await waitFor(() => expect(bells()).toHaveLength(1));
    expect(bells()[0].getAttribute("aria-label")).toBe(LABEL);
  });

  it.each([1, 3])("%i card(s), one panel open → labels unchanged, one panel", async (n) => {
    await renderWith(n);
    fireEvent.click(bells()[0]);
    expect(screen.getAllByTestId("alert-panel")).toHaveLength(1);
    expect(bells()[0]).toHaveAttribute("aria-expanded", "true");
    expect(screen.getAllByText(LABEL)).toHaveLength(n);
  });
});

// MEH-2849: #4000 moved the card heart to the top-END corner — where this bell
// sat — so the bell covered the heart and a tap meant to remove a favourite hit
// «עדכונים» (E2E 31-favorites-journey-d D2, 08/11). The bell must sit in the
// corner OPPOSITE the heart. ProducerCard is mocked above, so the heart's
// corner is read from its source: if either of them moves into the other's
// corner, this goes red.
describe("MEH-2849 · the bell sits opposite the card heart", () => {
  it("bell at top-start, heart at top-end — never the same corner", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const src = fs.readFileSync(path.resolve(__dirname, "../components/ProducerCard.jsx"), "utf8");
    expect(src).toContain("<CardHeart producer={producer}");
    const heart = fs.readFileSync(path.resolve(__dirname, "../components/CardHeart.jsx"), "utf8");
    const at = heart.indexOf('data-testid="card-heart"');
    expect(at, "control: ProducerCard still renders the card-heart").toBeGreaterThan(0);
    // The heart's className is the attribute right after its testid.
    // The className is a string or a template literal (shared action button).
    const heartClass = /className=\{?["`]([^"`]*)["`]/.exec(heart.slice(at, at + 400))?.[1] ?? "";
    const heartSide = /(?:^|\s)(start|end)-2(?:\s|$)/.exec(heartClass)?.[1];
    expect(heartSide, "control: the heart sits in a logical top corner").toMatch(/^(start|end)$/);
    await renderWith(1);
    const bellCls = bells()[0].className.split(/\s+/);
    const bellSide = bellCls.includes("start-2") ? "start" : bellCls.includes("end-2") ? "end" : null;
    expect(bellSide, "control: the bell sits in a logical top corner").not.toBeNull();
    expect(bellSide).not.toBe(heartSide);
    expect(bellSide).toBe("start");
    // …at sm+ too (the 44px heart sits at sm:end-3).
    const smHeart = /(?:^|\s)sm:(start|end)-3(?:\s|$)/.exec(heartClass)?.[1];
    expect(smHeart, "control: the heart has an sm corner").toMatch(/^(start|end)$/);
    const smBell = bellCls.includes("sm:start-3") ? "start" : bellCls.includes("sm:end-3") ? "end" : null;
    expect(smBell).not.toBe(smHeart);
    // At 200% text the bell grows to ~145px on a 166px card; the cap keeps it
    // 8px short of the heart (measured by the PR reviewer, 08/11).
    expect(bellCls).toEqual(expect.arrayContaining(["max-w-[calc(100%-58px)]", "sm:max-w-[calc(100%-76px)]"]));
  });
});

// MEH-2844 (Sapir 08/11): with the bell at top-start and the heart at top-end,
// both corners hold a control — /favorites tells the card so, and the card
// drops its no-photo seed (ProducerCard.test.jsx covers the card side).
describe("MEH-2844 · /favorites cards hold both top corners", () => {
  it("every card on /favorites is told its start corner is taken", async () => {
    await renderWith(3);
    const cards = screen.getAllByTestId("card");
    expect(cards).toHaveLength(3);
    for (const c of cards) expect(c.getAttribute("data-start-corner-control")).toBe("true");
  });
});

describe("the phone's Back (MEH-4467)", () => {
  it("closes the alerts sheet and stays on the page", async () => {
    screenWidth(375);
    standOnPage();
    await renderWith(1);
    fireEvent.click(screen.getByTestId("favorites-bell"));
    await expectBackCloses(() => screen.queryByTestId("alert-panel") !== null);
  });
});
