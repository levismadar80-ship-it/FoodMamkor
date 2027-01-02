/**
 * «קבוצת העדכונים לבתי עסק» row (Sapir 27/11, placement א׳): it renders the
 * server's invite link in a new tab, and renders nothing when the server sent
 * none (pending business, organizer, link unset — producer_me.py
 * _community_invite_url, tests/test_business_community_row.py).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import CommunityRow from "@/components/producer/CommunityRow";

const put = vi.fn();
vi.mock("@/lib/api", () => ({ default: { put: (...a) => put(...a) } }));
vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

const INVITE = "https://example.invalid/community-row-fake-invite";

const ok = (hints) => ({ data: { dismissed_hints: hints, customer_questions_missing: [] } });
const tapJoined = () => {
  fireEvent.click(screen.getByRole("button", { name: "menu_aria" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "joined" }));
};
beforeEach(() => put.mockReset());

describe("CommunityRow", () => {
  it("«כבר הצטרפתי» saves the choice and hides the row; «ביטול» brings it back", async () => {
    render(<CommunityRow inviteUrl={INVITE} producer={{ dismissed_hints: [] }} />);
    put.mockResolvedValueOnce(ok(["community:joined"]));
    tapJoined();
    expect(put).toHaveBeenCalledWith("/producers/me/dismissed-hints", { key: "community:joined", dismissed: true });
    expect(await screen.findByTestId("community-row-hidden")).toBeTruthy();
    expect(screen.queryByTestId("community-row")).toBeNull();
    put.mockResolvedValueOnce(ok([]));
    fireEvent.click(screen.getByRole("button", { name: "undo" }));
    expect(await screen.findByTestId("community-row-cta")).toBeTruthy();
  });

  it("on the next visit a hidden row is gone, notice included", () => {
    const { container } = render(<CommunityRow inviteUrl={INVITE} producer={{ dismissed_hints: ["community:joined"] }} />);
    expect(container.innerHTML).toBe("");
  });

  it("a failed save keeps the row and says so", async () => {
    render(<CommunityRow inviteUrl={INVITE} producer={{ dismissed_hints: [] }} />);
    put.mockRejectedValueOnce(new Error("offline"));
    tapJoined();
    expect(await screen.findByTestId("community-row-error")).toBeTruthy();
    expect(screen.getByTestId("community-row-cta")).toBeTruthy();
  });

  it("links to the invite in a new tab, named by the row title", () => {
    render(<CommunityRow inviteUrl={INVITE} />);
    const cta = screen.getByTestId("community-row-cta");
    expect(cta.getAttribute("href")).toBe(INVITE);
    expect(cta.getAttribute("target")).toBe("_blank");
    expect(cta.getAttribute("rel")).toBe("noopener noreferrer");
    expect(cta.textContent).toBe("cta");
    expect(cta.getAttribute("aria-describedby")).toBe("community-row-title opens-new-window");
    expect(screen.getByText("title").id).toBe("community-row-title");
  });

  for (const empty of [null, undefined, ""]) {
    it(`renders nothing for inviteUrl=${JSON.stringify(empty)}`, () => {
      const { container } = render(<CommunityRow inviteUrl={empty} />);
      expect(container.innerHTML).toBe("");
    });
  }
});
