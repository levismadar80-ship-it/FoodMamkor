/**
 * MEH-3652: the owner's own text is never rewritten. When it holds a long
 * dash the card offers to swap it for a comma, and the owner decides.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { TAGLINE_MAX } from "@/lib/business-text-limits";
import { hasLongDash, replaceLongDashes } from "@/lib/long-dash";
import cases from "../../tests/fixtures/long_dash_cases.json";
import { DescriptionCard } from "@/app/[locale]/producer/dashboard/edit/cards";

vi.mock("@/i18n/navigation", () => ({ Link: ({ children }) => <span>{children}</span> }));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn() },
}));

const D = he.dashboard.producer.description_card;
const DASH = "\u2014";
const SHORT = "\u2013";

const renderCard = (profile) =>
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <DescriptionCard profile={profile} onSave={vi.fn()} />
    </NextIntlClientProvider>,
  );
const offers = () => screen.queryAllByRole("button", { name: D.dash_offer_cta });

beforeEach(() => vi.clearAllMocks());

describe("lib/long-dash", () => {
  // The server cleans the model's text by the same rules and runs the same cases.
  it.each(cases)("$text, as on the server", ({ text, clean }) => {
    expect(replaceLongDashes(text)).toBe(clean);
  });

  it.each([
    [`דבש ${DASH} מהכוורת`, "דבש, מהכוורת"],
    [`דבש${DASH}מהכוורת`, "דבש, מהכוורת"],
    [`דבש ${SHORT} מהכוורת`, "דבש, מהכוורת"],
    [`א ${DASH} ב ${DASH} ג`, "א, ב, ג"],
    [`דבש ${DASH}${DASH} מהכוורת`, "דבש, מהכוורת"],
    [`טרי. ${DASH} מהכוורת`, "טרי. מהכוורת"],
    [`טרי ${DASH}, מתוק`, "טרי, מתוק"],
    [`א ${DASH} ${DASH} ב`, "א, ב"],
    [`דבש\u00A0${DASH} טרי`, "דבש, טרי"],
    [`משנת 1990 ${DASH} ב2000`, "משנת 1990, ב2000"],
    [`ראשון ${DASH} חמישי, דבש ${DASH} טרי`, `ראשון${SHORT}חמישי, דבש, טרי`],
  ])("%j → %j", (from, to) => {
    expect(hasLongDash(from)).toBe(true);
    expect(replaceLongDashes(from)).toBe(to);
  });

  it.each([
    "",
    "דבש ללא־סוכר מבית-שמש",
    `10:00${SHORT}14:00`,
    `10:00 ${DASH} 14:00`,
    `ראשון ${DASH} חמישי`,
    `₪20 ${SHORT} ₪30`,
    `ראשון ${DASH} שני ${DASH} שלישי`,
    `א (${DASH}) ב`,
    `${DASH} דבש\n${DASH} ריבה`,
  ])("no offer for %j", (text) => {
    expect(hasLongDash(text)).toBe(false);
  });
});

describe("DescriptionCard long-dash offer", () => {
  it("shows nothing when the texts have no long dash", () => {
    renderCard({ description: "דבש מהכוורת", short_description: "10:00 עד 14:00" });
    expect(offers()).toHaveLength(0);
  });

  it("swaps only on a click, and saves only on save", async () => {
    api.put.mockResolvedValueOnce({ data: {} });
    renderCard({ description: `דבש ${DASH} מהכוורת` });
    expect(screen.getByLabelText(D.desc_label)).toHaveValue(`דבש ${DASH} מהכוורת`);
    expect(screen.getByText(D.dash_offer.replace("{mark}", DASH))).toBeInTheDocument();
    fireEvent.click(offers()[0]);
    expect(screen.getByLabelText(D.desc_label)).toHaveValue("דבש, מהכוורת");
    expect(screen.getByLabelText(D.desc_label)).toHaveFocus();
    expect(offers()).toHaveLength(0);
    expect(api.put).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: D.save_cta }));
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith("/producers/me", {
        description: "דבש, מהכוורת",
        short_description: null,
        seen: { description: `דבש ${DASH} מהכוורת` },
      }),
    );
  });

  it("makes no offer that would push the text past its limit", () => {
    const full = `${"א".repeat(TAGLINE_MAX - 2)}${DASH}ב`;
    renderCard({ short_description: full });
    expect(full).toHaveLength(TAGLINE_MAX);
    expect(offers()).toHaveLength(0);
  });

  it("offers per field, and an ignored offer does not block saving", async () => {
    api.put.mockResolvedValueOnce({ data: {} });
    renderCard({ description: `א ${DASH} ב`, short_description: `ג ${DASH} ד` });
    expect(offers()).toHaveLength(2);
    expect(offers()[0]).toHaveAccessibleDescription(D.desc_label);
    expect(offers()[1]).toHaveAccessibleDescription(D.tagline_label);
    fireEvent.click(offers()[1]);
    expect(offers()).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: D.save_cta }));
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith("/producers/me", {
        description: `א ${DASH} ב`,
        short_description: "ג, ד",
        seen: { description: `א ${DASH} ב`, short_description: `ג ${DASH} ד` },
      }),
    );
  });
});
