// MEH-2982 — a guest tapping the join button on a group buy goes to /login
// WITH a redirect back to the group buy. Before the fix it was a bare "/login",
// so after signing in she landed on "/" and had to find the group buy again.
// MEH-3679: the tap now opens the shared sign-in window first; its «היכנסו»
// link carries the same redirect (the Google path: GroupBuyJoinSignInInPlace).
// Mocks copied from GroupBuyCommit422.test.jsx; useAuth answers "signed out".
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import api from "@/lib/api";
import GroupBuyDetailClient from "@/app/[locale]/group-buys/[id]/GroupBuyDetailClient";

const mockPush = vi.fn();
// MEH-2544: the page's business row is OwnerRow, which links via @/i18n/navigation.
vi.mock("@/i18n/navigation", () => ({
  // MEH-4088: Breadcrumb prefetches on intent (useIntentPrefetch → useRouter).
  useRouter: () => ({ prefetch: () => {}, push: () => {}, replace: () => {} }),
  Link: ({ children, href, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));

// MEH-2982: signed OUT — the commit button must send her to /login and back.
// MEH-3130: mutable so one test can come back signed in.
const auth = vi.hoisted(() => ({ user: null }));
vi.mock("@/lib/auth-context", () => {
  // MEH-4182: ReportButton reads useOptionalAuth.
  const mod = (() => ({
  useAuth: () => ({ user: auth.user, loading: false }),
}))();
  return { ...mod, useOptionalAuth: mod.useOptionalAuth ?? mod.useAuth };
});

vi.mock("next-intl", () => ({
  useLocale: () => "he",
  useTranslations: () => {
    const t = (key) => key;
    t.rich = (key) => key;
    return t;
  },
}));

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("@/lib/format-date", () => ({
  formatEventDate: () => "1 בינואר 2099", formatDate: () => "1 בינואר 2099",
}));

// An open, joinable group buy with a far-future deadline.
const OPEN_GB = {
  id: "gb-1",
  title: "קבוצת רכישה לדוגמה",
  status: "open",
  deadline: "2099-01-01T00:00:00Z",
  min_participants: 2,
  max_participants: 10,
  commits_count: 0,
  price_per_unit_regular: 100,
  price_per_unit_group: 80,
  user_committed: false,
  user_commit: null,
};

vi.mock("@/lib/api", () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ data: OPEN_GB })),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    delete: vi.fn(() => Promise.resolve({})),
  },
}));

describe("GroupBuyDetailClient — guest join (MEH-2982)", () => {
  it("sends the guest to /login with a redirect back to this group buy", async () => {
    window.history.pushState({}, "", "/group-buys/gb-1");
    render(<GroupBuyDetailClient id="gb-1" />);
    const submit = await screen.findByRole("button", { name: "submit_login" });
    fireEvent.click(submit);
    const login = await screen.findByRole("link", { name: "login_cta" });
    expect(login).toHaveAttribute("href", "/login?redirect=%2Fgroup-buys%2Fgb-1");
  });

  it("an English reader goes to the English login page", async () => {
    mockPush.mockClear();
    window.history.pushState({}, "", "/en/group-buys/gb-1");
    render(<GroupBuyDetailClient id="gb-1" />);
    const [submit] = await screen.findAllByRole("button", { name: "submit_login" });
    fireEvent.click(submit);
    // The sign-in window's link is a plain <a>, so it carries the language.
    const login = await screen.findByRole("link", { name: "login_cta" });
    expect(login).toHaveAttribute("href", "/en/login?redirect=%2Fen%2Fgroup-buys%2Fgb-1");
    window.history.pushState({}, "", "/");
  });
});

// MEH-3130: the quantity chosen before «כניסה להצטרפות» survives the trip.
describe("GroupBuyDetailClient — guest quantity kept across sign-in (MEH-3130)", () => {
  it("closing the window without signing in leaves no note for the next person", async () => {
    sessionStorage.clear();
    render(<GroupBuyDetailClient id="gb-1" />);
    fireEvent.change(await screen.findByTestId("group-buy-note"), { target: { value: "אלרגיה" } });
    fireEvent.click(screen.getByRole("button", { name: "submit_login" }));
    await screen.findByRole("link", { name: "login_cta" });
    expect(sessionStorage.getItem("group_buy_draft_note_gb-1")).toBe("אלרגיה");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await waitFor(() => expect(sessionStorage.getItem("group_buy_draft_note_gb-1")).toBeNull());
  });

  it("a guest's quantity is kept, and restored (then cleared) once signed in", async () => {
    mockPush.mockClear();
    sessionStorage.clear();
    window.history.pushState({}, "", "/group-buys/gb-1");
    const { unmount } = render(<GroupBuyDetailClient id="gb-1" />);
    const qty = await screen.findByLabelText("quantity_label");
    fireEvent.change(qty, { target: { value: "3" } });
    fireEvent.change(screen.getByTestId("group-buy-note"), { target: { value: "אלרגיה" } });
    fireEvent.click(screen.getByRole("button", { name: "submit_login" }));
    await screen.findByRole("link", { name: "login_cta" });
    expect(sessionStorage.getItem("group_buy_draft_qty_gb-1")).toBe("3");
    unmount();

    auth.user = { id: "u-1" };
    try {
      render(<GroupBuyDetailClient id="gb-1" />);
      const back = await screen.findByLabelText("quantity_label");
      await waitFor(() => expect(back.value).toBe("3"));
      expect(sessionStorage.getItem("group_buy_draft_qty_gb-1")).toBeNull();
      // MEH-4467: the note takes the same trip, and is sent with the join.
      expect(screen.getByTestId("group-buy-note")).toHaveValue("אלרגיה");
      expect(sessionStorage.getItem("group_buy_draft_note_gb-1")).toBeNull();
      const [join] = screen.getAllByRole("button", { name: "submit_join" });
      await waitFor(() => expect(join).toBeEnabled());
      fireEvent.click(join);
      await waitFor(() => expect(api.post).toHaveBeenCalledWith("/group-buys/gb-1/commit", { quantity: 3, note: "אלרגיה" }));
    } finally {
      auth.user = null;
      window.history.pushState({}, "", "/");
    }
  });
});
