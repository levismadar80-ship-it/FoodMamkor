/**
 * MEH-4467 — the owner-invite page's token and load states, after the token
 * and the read outcome stopped being copied into state by effects.
 *
 * The link is a bearer credential (MEH-2974): /owner-invite/<token> moves it
 * to this tab's storage and swaps the address, a tab that refuses storage
 * keeps it in memory, and a dead link (404) stays dead even though the stored
 * token is dropped.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import OwnerInviteClient from "@/app/[locale]/owner-invite/OwnerInviteClient";

const replace = vi.fn();
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  useRouter: () => ({ replace, push: vi.fn() }),
}));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: null, loading: false, refreshUser: vi.fn() }),
}));
vi.mock("@/lib/api", async () => (await import("./helpers/owner-link-api")).ownerLinkApi());
vi.mock("@/components/GoogleAuthButton", () => ({
  default: () => <button type="button" data-testid="google-button" />,
}));
vi.mock("@/components/PasswordInput", () => ({
  default: ({ value, onChange }) => <input data-testid="pw" type="password" value={value} onChange={onChange} />,
}));

const TOKEN = "t".repeat(43);
const KEY = "mehamakor.ownerInviteToken";
const INVITE = {
  producer_name: "מאפיית הגבעה",
  email: "owner@example.com",
  requires_farmer_declaration: false,
  will_publish: false,
  preview: null,
};
const httpError = (status) => Object.assign(new Error(String(status)), { response: { status, data: {} } });

function wrap(ui) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      {ui}
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
});

describe("owner invite — token handling", () => {
  it("stashes the path's token and swaps the address, before any request", () => {
    wrap(<OwnerInviteClient tokenFromPath={TOKEN} />);
    expect(window.sessionStorage.getItem(KEY)).toBe(TOKEN);
    expect(replace).toHaveBeenCalledWith("/owner-invite");
    expect(api.open).not.toHaveBeenCalled();
    expect(screen.queryByTestId("owner-invite-invalid")).toBeNull();
  });

  it("with nothing stored shows the dead-link view, without calling the server", () => {
    wrap(<OwnerInviteClient />);
    expect(screen.getByTestId("owner-invite-invalid")).toBeInTheDocument();
    expect(api.open).not.toHaveBeenCalled();
  });

  it("reads the stored token and loads the invite once", async () => {
    window.sessionStorage.setItem(KEY, TOKEN);
    api.open.mockResolvedValue({ data: INVITE });
    wrap(<OwnerInviteClient />);
    expect(await screen.findByTestId("owner-invite-ready")).toBeInTheDocument();
    expect(api.open).toHaveBeenCalledTimes(1);
    expect(api.open).toHaveBeenCalledWith({ token: TOKEN });
  });

  it("a tab that refuses storage keeps the path's token in memory and still loads", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    try {
      api.open.mockResolvedValue({ data: INVITE });
      wrap(<OwnerInviteClient tokenFromPath={TOKEN} />);
      expect(await screen.findByTestId("owner-invite-ready")).toBeInTheDocument();
      expect(replace).not.toHaveBeenCalled();
      expect(api.open).toHaveBeenCalledTimes(1);
    } finally {
      setItem.mockRestore();
    }
  });

  it("a dead link (404) drops the stored token and stays on the dead-link view", async () => {
    window.sessionStorage.setItem(KEY, TOKEN);
    api.open.mockRejectedValue(httpError(404));
    wrap(<OwnerInviteClient />);
    expect(await screen.findByTestId("owner-invite-invalid")).toBeInTheDocument();
    expect(screen.getByTestId("claim-new-link")).toBeInTheDocument();
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
    expect(api.open).toHaveBeenCalledTimes(1);
  });

  it("a server fault offers a retry, and the retry loads the invite", async () => {
    window.sessionStorage.setItem(KEY, TOKEN);
    api.open.mockRejectedValueOnce(httpError(500)).mockResolvedValueOnce({ data: INVITE });
    wrap(<OwnerInviteClient />);
    fireEvent.click(await screen.findByTestId("owner-invite-retry"));
    expect(await screen.findByTestId("owner-invite-ready")).toBeInTheDocument();
    expect(api.open).toHaveBeenCalledTimes(2);
  });
});
