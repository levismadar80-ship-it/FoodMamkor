/**
 * MEH-4100 — the group's page draws from the server's own read: the heading is
 * in the server HTML, and the join button waits until it is known who looks.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToString } from "react-dom/server";
import { act, render, screen, waitFor } from "@testing-library/react";
import GroupBuyDetailClient from "@/app/[locale]/group-buys/[id]/GroupBuyDetailClient";

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ prefetch: () => {}, push: () => {}, replace: () => {} }),
  Link: ({ children }) => <span>{children}</span>,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
const auth = { user: null, loading: false };
vi.mock("@/lib/auth-context", () => ({ useAuth: () => auth, useOptionalAuth: () => auth }));
vi.mock("next-intl", () => ({
  useLocale: () => "he",
  useTranslations: (ns) => (key) => `${ns}.${key}`,
}));
vi.mock("@/lib/use-user-city", () => ({ readUserCity: () => null, useUserCity: () => ({}), useUserCityInRender: () => null }));

const GB = {
  id: "gb-1", producer_id: "p-1", producer_name: "מאפיית שקד", title: "מארז לחמים", status: "open",
  deadline: "2099-01-01T00:00:00Z", min_participants: 5, max_participants: null, commits_count: 1,
  price_per_unit_regular: "100.00", price_per_unit_group: "80.00", user_committed: false, user_commit: null,
};
const get = vi.fn();
vi.mock("@/lib/api", () => ({ default: { get: (...a) => get(...a), post: vi.fn(), delete: vi.fn() } }));

const page = () => <GroupBuyDetailClient id="gb-1" initialGroupBuy={GB} />;
const joinButton = () => screen.getByRole("button", { name: /group_buys\.detail\.submit_/ });

beforeEach(() => {
  auth.user = null;
  auth.loading = false;
  get.mockReset();
  get.mockRejectedValue(new Error("offline"));
});

describe("the group buy page in the server HTML (MEH-4100)", () => {
  it("has the heading and the group's title, also while sign-in is still being read", () => {
    auth.loading = true;
    expect(renderToString(page())).toMatch(/<h1[^>]*>מארז לחמים<\/h1>/);
  });

  it("stays on screen when the browser's own read fails", async () => {
    render(page());
    await waitFor(() => expect(get).toHaveBeenCalledWith("/group-buys/gb-1"));
    await act(() => Promise.resolve()); // the refused read reaches the page
    expect(screen.getByRole("heading", { level: 1, name: "מארז לחמים" })).toBeTruthy();
  });

  it("leaves the screen when the group is gone (404)", async () => {
    get.mockRejectedValue({ response: { status: 404 } });
    render(page());
    await waitFor(() => expect(screen.queryByRole("heading", { level: 1, name: "מארז לחמים" })).toBeNull());
  });

  it("a signed-in visitor's button stays closed while her own read fails", async () => {
    auth.user = { id: "u-1", role: "customer" };
    render(page());
    await waitFor(() => expect(get).toHaveBeenCalledWith("/group-buys/gb-1"));
    await act(() => Promise.resolve());
    expect(joinButton()).toBeDisabled();
  });

  it("the waitlist button of a full group waits for her own read too", () => {
    auth.user = { id: "u-1", role: "customer" };
    get.mockReturnValue(new Promise(() => {}));
    render(<GroupBuyDetailClient id="gb-1" initialGroupBuy={{ ...GB, max_participants: 5, commits_count: 5 }} />);
    expect(screen.getByTestId("group-buy-waitlist-join")).toBeDisabled();
  });

  it("a guest can join at once", () => {
    render(page());
    expect(joinButton()).toBeEnabled();
  });

  it("a signed-in visitor waits for her own read before the button works", async () => {
    auth.user = { id: "u-1", role: "customer" };
    /** @type {(v: unknown) => void} */
    let answer = () => {};
    const read = new Promise((resolve) => { answer = resolve; });
    get.mockImplementation((url) => (url === "/group-buys/gb-1" ? read : Promise.reject(new Error("offline"))));
    render(page());
    expect(joinButton()).toBeDisabled();
    await act(async () => answer({ data: GB }));
    expect(joinButton()).toBeEnabled();
  });
});
