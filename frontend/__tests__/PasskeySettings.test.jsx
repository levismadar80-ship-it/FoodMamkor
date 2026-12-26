import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, fireEvent, waitFor } from "@testing-library/react";
import { renderHe as render } from "./helpers/render-with-he";
import PasskeySettings from "@/app/[locale]/admin/settings/PasskeySettings";
import api from "@/lib/api";
import { createPasskey, getPasskeyAssertion } from "@/lib/webauthn";

/**
 * MEH-3305 — the admin's own passkeys card.
 *
 * Pinned: the three list counts (0 / 1 / many); the recovery codes are shown
 * once after the first passkey and gone after «שמרתי»; the proof sent before a
 * change is the strongest the account has (password with no passkey, the
 * device with one, a typed recovery code over the device); the card says so
 * when the environment has passkeys off.
 */

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/lib/webauthn", () => ({
  passkeysSupported: () => true,
  createPasskey: vi.fn(async () => ({ id: "new" })),
  getPasskeyAssertion: vi.fn(async () => ({ id: "assert" })),
}));

const row = (i, extra = {}) => ({
  id: `00000000-0000-0000-0000-00000000000${i}`,
  name: `מפתח ${i}`,
  synced: false,
  created_at: "2026-11-18T10:00:00Z",
  last_used_at: null,
  ...extra,
});
const state = (passkeys, extra = {}) => ({
  enabled: true,
  passkeys,
  recovery_codes_left: passkeys.length ? 10 : 0,
  has_password: true,
  ...extra,
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe("PasskeySettings", () => {
  it("0 passkeys: the empty line, the password field, no codes row", async () => {
    api.get.mockResolvedValue({ data: state([]) });
    render(<PasskeySettings />);
    expect(await screen.findByTestId("passkey-empty")).toHaveTextContent("עוד לא נוסף מפתח גישה.");
    expect(screen.getByLabelText("הסיסמה של החשבון")).toBeInTheDocument();
    expect(screen.queryByText(/קודי שחזור$/)).toBeNull();
  });

  it("1 passkey: one row with its name and «מסונכרן», no password field", async () => {
    api.get.mockResolvedValue({ data: state([row(1, { synced: true })]) });
    render(<PasskeySettings />);
    const rows = await screen.findAllByTestId("passkey-row");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("מפתח 1");
    expect(rows[0]).toHaveTextContent("מסונכרן");
    expect(screen.queryByLabelText("הסיסמה של החשבון")).toBeNull();
    expect(screen.getByText("נשארו 10 קודי שחזור")).toBeInTheDocument();
  });

  it("many passkeys: one row each", async () => {
    api.get.mockResolvedValue({ data: state([row(1), row(2), row(3)]) });
    render(<PasskeySettings />);
    expect(await screen.findAllByTestId("passkey-row")).toHaveLength(3);
  });

  it("the first passkey sends the password, then shows the codes once", async () => {
    api.get.mockResolvedValueOnce({ data: state([]) }).mockResolvedValue({ data: state([row(1)]) });
    api.post.mockImplementation(async (url) => {
      if (url === "/auth/passkey/register/options") return { data: { ticket: "t", options: {} } };
      return { data: { passkey: row(1), recovery_codes: ["AAAAA-BBBBB", "CCCCC-DDDDD"] } };
    });
    render(<PasskeySettings />);
    fireEvent.change(await screen.findByLabelText("הסיסמה של החשבון"), { target: { value: "example-pw-123456789" } });
    fireEvent.click(screen.getByTestId("passkey-add"));
    expect(await screen.findByTestId("passkey-codes")).toHaveTextContent("AAAAA-BBBBB");
    expect(api.post).toHaveBeenCalledWith("/auth/passkey/register/options", { password: "example-pw-123456789" });
    expect(createPasskey).toHaveBeenCalled();
    fireEvent.click(screen.getByText("שמרתי"));
    await waitFor(() => expect(screen.queryByTestId("passkey-codes")).toBeNull());
  });

  it("adding signs other devices out: the new token is stored, and the codes survive a failed reload", async () => {
    // MEH-3305: register/verify bumps token_version and returns this device's
    // new token. If the reload after it fails anyway, the one-time codes
    // must still be on screen: the server keeps only their hashes.
    localStorage.removeItem("token");
    api.get.mockResolvedValueOnce({ data: state([]) }).mockRejectedValue(new Error("network"));
    api.post.mockImplementation(async (url) => {
      if (url === "/auth/passkey/register/options") return { data: { ticket: "t", options: {} } };
      return {
        data: { passkey: row(1), recovery_codes: ["AAAAA-BBBBB"], access_token: "new-token" },
      };
    });
    render(<PasskeySettings />);
    fireEvent.change(await screen.findByLabelText("הסיסמה של החשבון"), { target: { value: "example-pw-123456789" } });
    fireEvent.click(screen.getByTestId("passkey-add"));
    expect(await screen.findByTestId("passkey-codes")).toHaveTextContent("AAAAA-BBBBB");
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId("passkey-codes")).toHaveTextContent("AAAAA-BBBBB");
    expect(localStorage.getItem("token")).toBe("new-token");
  });

  it("removing with a passkey asks the device; a typed code is sent instead of it", async () => {
    api.get.mockResolvedValue({ data: state([row(1), row(2)]) });
    api.post.mockImplementation(async (url) =>
      url === "/auth/passkey/step-up/options" ? { data: { ticket: "s", options: {} } } : { data: {} }
    );
    render(<PasskeySettings />);
    const rows = await screen.findAllByTestId("passkey-row");
    fireEvent.click(rows[0].querySelector("button"));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(`/auth/passkey/${row(1).id}/delete`, {
        ticket: "s",
        credential: { id: "assert" },
      })
    );
    expect(getPasskeyAssertion).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByLabelText("קוד שחזור"), { target: { value: "AAAAA-BBBBB" } });
    fireEvent.click((await screen.findAllByTestId("passkey-row"))[1].querySelector("button"));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(`/auth/passkey/${row(2).id}/delete`, {
        recovery_code: "AAAAA-BBBBB",
      })
    );
    expect(getPasskeyAssertion).toHaveBeenCalledTimes(1);
  });

  it("off in this environment: says so and offers no add button", async () => {
    api.get.mockResolvedValue({ data: state([], { enabled: false }) });
    render(<PasskeySettings />);
    expect(await screen.findByText("מפתח גישה לא זמין בסביבה הזאת.")).toBeInTheDocument();
    expect(screen.queryByTestId("passkey-add")).toBeNull();
  });

  // MEH-4804: Sapir's iPhone, 25/12. The only passkey was in Chrome on her PC.
  const refuse = (name) => Object.assign(new Error(name), { name });
  const CODE_LABEL = "קוד שחזור";
  const serve = () => {
    api.get.mockResolvedValue({ data: state([row(1)]) });
    api.post.mockImplementation(async (url) =>
      url.endsWith("/options") ? { data: { ticket: "t", options: {} } } : { data: { passkey: row(2) } }
    );
  };
  const calls = (url) => api.post.mock.calls.filter(([u]) => u === url);

  it("no passkey on this device: says so and moves to the code field, above the add button", async () => {
    serve();
    getPasskeyAssertion.mockRejectedValueOnce(refuse("NotAllowedError"));
    render(<PasskeySettings />);
    fireEvent.click(await screen.findByTestId("passkey-add"));
    expect(await screen.findByText(/לא הצלחנו לאמת עם מפתח גישה במכשיר הזה/)).toBeInTheDocument();
    const field = screen.getByLabelText(CODE_LABEL);
    expect(field).toHaveFocus();
    expect(field.compareDocumentPosition(screen.getByTestId("passkey-add"))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(calls("/auth/passkey/register/options")).toHaveLength(0);
  });

  it("the new passkey's prompt stopped: a second tap finishes on the same approval, no second code", async () => {
    serve();
    createPasskey.mockRejectedValueOnce(refuse("NotAllowedError"));
    render(<PasskeySettings />);
    fireEvent.change(await screen.findByLabelText(CODE_LABEL), { target: { value: "AAAAA-BBBBB" } });
    fireEvent.click(screen.getByTestId("passkey-add"));
    expect(await screen.findByText(/האישור התקבל, אבל המפתח עוד לא נוסף/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("passkey-add")).toBeEnabled());
    fireEvent.click(screen.getByTestId("passkey-add"));
    await waitFor(() => expect(calls("/auth/passkey/register/verify")).toHaveLength(1));
    expect(calls("/auth/passkey/register/options")).toEqual([
      ["/auth/passkey/register/options", { recovery_code: "AAAAA-BBBBB" }],
    ]);
    expect(getPasskeyAssertion).not.toHaveBeenCalled();
  });

  it("this device already has one: says so", async () => {
    serve();
    createPasskey.mockRejectedValueOnce(refuse("InvalidStateError"));
    render(<PasskeySettings />);
    fireEvent.click(await screen.findByTestId("passkey-add"));
    expect(await screen.findByText(/במכשיר הזה כבר יש מפתח גישה/)).toBeInTheDocument();
  });

  it.each([
    ["/oauth/authorize?client_id=a", true],
    ["/en/oauth/authorize?client_id=a", true],
    ["https://evil.example.com/oauth/authorize?x=1", false],
    ["//evil.example.com/oauth/authorize?x=1", false],
    ["/admin", false],
  ])("after adding, the way back shows only for the consent page: %s", async (back, shown) => {
    window.history.replaceState(null, "", `/admin/settings?return=${encodeURIComponent(back)}`);
    serve();
    render(<PasskeySettings />);
    fireEvent.click(await screen.findByTestId("passkey-add"));
    await waitFor(() => expect(calls("/auth/passkey/register/verify")).toHaveLength(1));
    await waitFor(() => expect(screen.getByTestId("passkey-add")).toBeEnabled());
    await waitFor(() => expect(screen.queryAllByText("חזרה לאישור החיבור")).toHaveLength(shown ? 1 : 0));
    window.history.replaceState(null, "", "/");
  });

  // The path is written in the code and only the query comes from the URL
  // (CodeQL: client-side XSS and redirect, 26/12).
  it.each([
    ["/oauth/authorize?client_id=a&state=x%2Fy", "/oauth/authorize?client_id=a&state=x%2Fy"],
    ["/en/oauth/authorize?client_id=a", "/en/oauth/authorize?client_id=a"],
  ])("the way back goes to the consent page with the same request: %s", async (back, goesTo) => {
    const real = window.location;
    const assign = vi.fn();
    const search = `?return=${encodeURIComponent(back)}`;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { assign, search, pathname: "/admin/settings", hash: "", origin: real.origin, href: real.href },
    });
    try {
      serve();
      render(<PasskeySettings />);
      fireEvent.click(await screen.findByTestId("passkey-add"));
      fireEvent.click(await screen.findByText("חזרה לאישור החיבור"));
      expect(assign).toHaveBeenCalledWith(goesTo);
    } finally {
      Object.defineProperty(window, "location", { configurable: true, value: real });
    }
  });

  it("a first passkey added from the consent page: the way back waits until the codes are saved", async () => {
    window.history.replaceState(null, "", "/admin/settings?return=%2Foauth%2Fauthorize%3Fclient_id%3Da");
    api.get.mockResolvedValueOnce({ data: state([]) }).mockResolvedValue({ data: state([row(1)]) });
    api.post.mockImplementation(async (url) =>
      url.endsWith("/options")
        ? { data: { ticket: "t", options: {} } }
        : { data: { passkey: row(1), recovery_codes: ["AAAAA-BBBBB"] } }
    );
    render(<PasskeySettings />);
    fireEvent.click(await screen.findByTestId("passkey-add"));
    await screen.findByTestId("passkey-codes");
    await screen.findByTestId("passkey-row");
    expect(screen.queryByText("חזרה לאישור החיבור")).toBeNull();
    fireEvent.click(screen.getByText("שמרתי"));
    expect(await screen.findByText("חזרה לאישור החיבור")).toBeInTheDocument();
    window.history.replaceState(null, "", "/");
  });

  it("«already here» drops the approval: the next tap asks for a fresh one", async () => {
    serve();
    createPasskey.mockRejectedValueOnce(refuse("InvalidStateError"));
    render(<PasskeySettings />);
    fireEvent.click(await screen.findByTestId("passkey-add"));
    await screen.findByText(/במכשיר הזה כבר יש מפתח גישה/);
    await waitFor(() => expect(screen.getByTestId("passkey-add")).toBeEnabled());
    fireEvent.click(screen.getByTestId("passkey-add"));
    await waitFor(() => expect(calls("/auth/passkey/register/options")).toHaveLength(2));
  });
});
