/**
 * MEH-4235 — the DescriptionCard no longer edits or saves `instagram`.
 *
 * MEH-1261 F5 had added it to this card's save so an edit in the AI-assist
 * form was not lost. The handle has one editor, the contact card
 * (ContactChannelsCard.jsx), and the description writer no longer sends it to
 * the model. While both cards saved it, this card sent the copy it read at
 * mount, so its next save undid an Instagram change made in the contact card.
 *
 * REUSES: __tests__/EditTabDescriptionCard.test.jsx harness (real
 * NextIntlClientProvider + he.json, api/toast mocked).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { DescriptionCard } from "@/app/[locale]/producer/dashboard/edit/cards";

// MEH-1306: cards.jsx now imports @/i18n/navigation (view-on-page link);
// mock it so createNavigation's next/navigation import never loads in jsdom.
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn() },
}));
vi.mock("@/lib/toast", () => ({
  showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const D = he.dashboard.producer.description_card;

function renderCard(profile = {}) {
  const onSave = vi.fn();
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <DescriptionCard profile={profile} onSave={onSave} />
    </NextIntlClientProvider>,
  );
  return { onSave };
}

const openAssist = () =>
  fireEvent.click(screen.getByRole("button", { name: D.assist_cta }));

beforeEach(() => {
  vi.clearAllMocks();
});

describe("DescriptionCard — instagram is the contact card's (MEH-4235)", () => {
  it("a save after the contact card changed the handle leaves instagram alone", async () => {
    // Red before MEH-4235: the PUT carried instagram "old_handle", the
    // mount-time copy, and reverted the contact card's newer value.
    api.put.mockResolvedValueOnce({});
    const onSave = vi.fn();
    const ui = (profile) => (
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <DescriptionCard profile={profile} onSave={onSave} />
      </NextIntlClientProvider>
    );
    const { rerender } = render(ui({ description: "תיאור", instagram: "old_handle" }));
    rerender(ui({ description: "תיאור", instagram: "new_handle" }));
    fireEvent.change(screen.getByPlaceholderText(D.desc_placeholder), {
      target: { value: "תיאור חדש" },
    });
    fireEvent.click(screen.getByRole("button", { name: D.save_cta }));
    await screen.findByRole("button", { name: D.saved });
    expect(api.put).toHaveBeenCalledWith("/producers/me", {
      description: "תיאור חדש",
      short_description: null,
      seen: expect.any(Object),
    });
    expect(onSave).toHaveBeenCalledWith({ description: "תיאור חדש", short_description: null });
  });

  it("the assist form adds only its three questions", () => {
    // Red before MEH-4235: a fourth field (the Instagram handle) opened with it.
    renderCard({ description: "תיאור" });
    const before = screen.getAllByRole("textbox").length;
    openAssist();
    expect(screen.getByText(D.q_sell_label)).toBeInTheDocument();
    expect(screen.getAllByRole("textbox")).toHaveLength(before + 3);
  });
});
