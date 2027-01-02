/**
 * MEH-4379 — «המטבח שלכם» in the kashrut card, and its mark on the business page.
 * Real NextIntlClientProvider + he.json, same harness as EditTabKashrutCard.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { KashrutCard } from "@/app/[locale]/producer/dashboard/edit/cards";
import KashrutBadgeStrip from "@/components/KashrutBadgeStrip";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn() },
}));

const K = he.dashboard.producer.kashrut;

const wrap = (ui) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      {ui}
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: [] });
  api.put.mockResolvedValue({ data: {} });
});

const choice = () => screen.getByTestId("kashrut-kitchen-choice");
const picked = () => within(choice()).queryByRole("radio", { checked: true })?.dataset.value;
const pick = (value) =>
  fireEvent.click(within(choice()).getAllByRole("radio").find((el) => el.dataset.value === value));

describe("dashboard: «המטבח שלכם»", () => {
  it("shows the label, the where-line and the three choices, none picked", () => {
    wrap(<KashrutCard profile={{ kashrut_badges: [] }} />);
    expect(screen.getByRole("radiogroup", { name: K.kitchen_label })).toBeInTheDocument();
    expect(screen.getByText(K.kitchen_helper)).toBeInTheDocument();
    expect(picked()).toBe("");
    expect(screen.getAllByRole("radio").map((o) => o.textContent)).toEqual([
      K.kitchen_placeholder, "חלבי", "בשרי", "פרווה",
    ]);
  });

  it("a choice saves at once and reports the patch to the page", async () => {
    const onSave = vi.fn();
    wrap(<KashrutCard profile={{ kashrut_badges: [] }} onSave={onSave} />);
    pick("meat");
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith("/producers/me", { kashrut_dairy: "meat" }),
    );
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ kashrut_dairy: "meat" }));
  });

  it("back to «not chosen» sends null, and a failed save puts the old value back", async () => {
    api.put.mockRejectedValueOnce({ response: { data: { detail: "x" } } });
    wrap(<KashrutCard profile={{ kashrut_badges: [], kashrut_dairy: "dairy" }} />);
    expect(picked()).toBe("dairy");
    pick("");
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith("/producers/me", { kashrut_dairy: null }),
    );
    await waitFor(() => expect(picked()).toBe("dairy"));
  });
});

describe("business page: the kitchen beside the kashrut line", () => {
  const strip = (props) =>
    wrap(<KashrutBadgeStrip variant="quiet" verified_at="2026-01-01T00:00:00" badges={["rabanut"]} {...props} />);

  it("shows «· בשרי» after the badge when the business chose meat", () => {
    strip({ kitchen: "meat" });
    expect(screen.getByTestId("kashrut-kitchen-mark").textContent).toBe("בשרי");
  });

  it("shows nothing when no kitchen was chosen", () => {
    strip({ kitchen: null });
    expect(screen.queryByTestId("kashrut-kitchen-mark")).toBeNull();
  });

  // MEH-4821: as the card and the filter, which ask for the approval too.
  it("shows no badge that nobody approved", () => {
    strip({ kitchen: "meat", verified_at: null });
    expect(screen.queryByText(/כשר/)).toBeNull();
    expect(screen.queryByTestId("kashrut-kitchen-mark")).toBeNull();
  });

  it("hides the mark with the badge once the certificate expired", () => {
    strip({ kitchen: "dairy", expires_at: "2000-01-01T00:00:00" });
    expect(screen.queryByTestId("kashrut-kitchen-mark")).toBeNull();
  });
});
