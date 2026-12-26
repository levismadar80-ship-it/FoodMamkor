/**
 * MEH-4467 — «כניסה בלי סיסמה» on /settings → security, for a business owner.
 * Cells: 0 / 1 / many devices × adding closed / proof / one more tap; removing
 * closed / proof; off, load error, a browser that cannot, no way to prove.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { screen, fireEvent, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";
import he from "../messages/he.json";
import { renderHe } from "./helpers/render-with-he";
import { uuidFor } from "./helpers/contract-row";
import OwnerPasskeyCard from "@/components/OwnerPasskeyCard";
import { PASSKEY_DEVICE_KEY } from "@/lib/owner-passkey";

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
const device = vi.hoisted(() => ({ create: vi.fn(), supported: true }));
const who = vi.hoisted(() => ({ role: "producer" }));
const google = vi.hoisted(() => ({ handlers: /** @type {any} */ (null) }));
vi.mock("@/lib/api", () => ({ default: api }));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: { id: 7, role: who.role }, loading: false }),
}));
vi.mock("@/lib/webauthn", () => ({
  createPasskey: device.create,
  passkeysSupported: () => device.supported,
}));
vi.mock("@/lib/use-google-code-sign-in", () => ({
  useGoogleCodeSignIn: (_id, handlers) => {
    google.handlers = handlers;
    return { start: () => handlers.onIdToken("google-token"), busy: false };
  },
}));

const C = he.settings.security.owner_passkey;
const APPS = he.settings.security.connected_apps;
const tpl = (s, vars) => s.replace(/\{(\w+)\}/g, (_, k) => vars[k]);
const row = (name, extra = {}) => ({
  id: uuidFor(name ?? "none"),
  name,
  created_at: "2026-12-20T10:00:00Z",
  last_used_at: null,
  synced: false,
  ...extra,
});
const list = (passkeys, extra = {}) => ({ data: { enabled: true, passkeys, proofs: ["password"], ...extra } });
const refuse = (status, detail) => Object.assign(new Error("x"), { response: { status, data: { detail } } });

const renderCard = () =>
  renderHe(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <OwnerPasskeyCard />
    </SWRConfig>,
  );
/** What the browser kept. @param {string} key */
// eslint-disable-next-line no-restricted-syntax -- a test reading what the screen stored, nothing on screen
const kept = (key) => localStorage.getItem(key);

const openAdd = async () => fireEvent.click(await screen.findByTestId("owner-passkey-add"));
const typePassword = (scope, value) =>
  fireEvent.change(within(scope).getByLabelText(new RegExp(he.settings.security.password.current_label), { selector: "input" }), { target: { value } });

beforeEach(() => {
  api.get.mockReset();
  api.post.mockReset();
  device.create.mockReset().mockResolvedValue({ id: "cred" });
  device.supported = true;
  who.role = "producer";
  localStorage.clear();
  localStorage.setItem("token", "old");
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("what the card shows", () => {
  it("off and no device: nothing", async () => {
    api.get.mockResolvedValue(list([], { enabled: false }));
    renderCard();
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.queryByTestId("owner-passkey-card")).toBeNull();
    expect(screen.queryByTestId("owner-passkey-failed")).toBeNull();
  });

  it("off with a device: it can still be removed, none can be added", async () => {
    api.get.mockResolvedValue(list([row("iPhone")], { enabled: false }));
    renderCard();
    expect(await screen.findByText("iPhone")).toBeTruthy();
    expect(screen.getByText(C.remove)).toBeTruthy();
    expect(screen.queryByTestId("owner-passkey-add")).toBeNull();
  });

  it("a customer is not asked about, and sees nothing", () => {
    who.role = "consumer";
    renderCard();
    expect(api.get).not.toHaveBeenCalled();
    expect(screen.queryByTestId("owner-passkey-card")).toBeNull();
  });

  it("the server does not know the page yet (404): nothing, not an error", async () => {
    api.get.mockRejectedValue(refuse(404, "Not Found"));
    renderCard();
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByTestId("owner-passkey-card")).toBeNull();
  });

  it("a failed read where no device was added: nothing, it may be switched off", async () => {
    api.get.mockRejectedValue(refuse(500, null));
    renderCard();
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByTestId("owner-passkey-card")).toBeNull();
  });

  it("a failed read says so, and «נסו שוב» reads again", async () => {
    localStorage.setItem(PASSKEY_DEVICE_KEY, "added");
    api.get.mockRejectedValueOnce(refuse(500, null)).mockResolvedValue(list([]));
    renderCard();
    fireEvent.click(await screen.findByTestId("owner-passkey-failed-retry"));
    expect(await screen.findByTestId("owner-passkey-add")).toBeTruthy();
    expect(screen.queryByTestId("owner-passkey-failed")).toBeNull();
  });

  it("many devices: name, when added, when used last or not yet", async () => {
    api.get.mockResolvedValue(list([row("iPhone", { last_used_at: "2026-12-23T10:00:00Z" }), row(null)]));
    renderCard();
    const rows = await screen.findAllByTestId("owner-passkey-row");
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain(APPS.last_used.split("{")[0]);
    expect(rows[1].textContent).toContain(C.unnamed);
    expect(rows[1].textContent).toContain(APPS.never_used);
  });

  it("a browser that cannot: a line instead of the button", async () => {
    device.supported = false;
    api.get.mockResolvedValue(list([]));
    renderCard();
    expect(await screen.findByText(C.unsupported)).toBeTruthy();
    expect(screen.queryByTestId("owner-passkey-add")).toBeNull();
  });

  it("no way to prove who asks: where to set a password", async () => {
    api.get.mockResolvedValue(list([], { proofs: [] }));
    renderCard();
    expect((await screen.findByRole("link", { name: C.no_proof_cta })).getAttribute("href")).toMatch(/\/forgot-password$/);
  });
});

describe("adding this device", () => {
  const server = () =>
    api.post.mockImplementation(async (url) =>
      url.endsWith("/options") ? { data: { ticket: "tk", options: { challenge: "c" } } } : { data: row("Windows") });

  it("password: proof, the device's window, then the row and the memory of it", async () => {
    api.get.mockResolvedValue(list([]));
    server();
    renderCard();
    await openAdd();
    typePassword(document.body, "pw");
    fireEvent.click(screen.getByRole("button", { name: C.proof_submit }));
    expect(await screen.findByText("Windows")).toBeTruthy();
    expect(screen.getByText(C.added_note)).toBeTruthy();
    expect(api.post).toHaveBeenNthCalledWith(1, "/auth/owner-passkey/register/options", { password: "pw" });
    expect(api.post).toHaveBeenNthCalledWith(2, "/auth/owner-passkey/register/verify",
      expect.objectContaining({ ticket: "tk", credential: { id: "cred" } }));
    expect(kept(PASSKEY_DEVICE_KEY)).toBe("added");
  });

  it("an empty password asks for it and sends nothing", async () => {
    api.get.mockResolvedValue(list([]));
    renderCard();
    await openAdd();
    fireEvent.click(screen.getByRole("button", { name: C.proof_submit }));
    expect(await screen.findByText(he.forms.missing.password)).toBeTruthy();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("a wrong password: the server's words, and the form stays", async () => {
    api.get.mockResolvedValue(list([]));
    api.post.mockRejectedValue(refuse(403, "הסיסמה שגויה"));
    renderCard();
    await openAdd();
    typePassword(document.body, "no");
    fireEvent.click(screen.getByRole("button", { name: C.proof_submit }));
    expect(await screen.findByText("הסיסמה שגויה")).toBeTruthy();
    expect(device.create).not.toHaveBeenCalled();
  });

  it("Google: its popup used up the tap, so the device is asked on one more", async () => {
    api.get.mockResolvedValue(list([], { proofs: ["google"] }));
    server();
    renderCard();
    await openAdd();
    fireEvent.click(screen.getByTestId("owner-passkey-proof-google"));
    const ready = await screen.findByRole("button", { name: C.ready_cta });
    expect(api.post).toHaveBeenCalledWith("/auth/owner-passkey/register/options", { id_token: "google-token" });
    expect(device.create).not.toHaveBeenCalled();
    fireEvent.click(ready);
    expect(await screen.findByText(C.added_note)).toBeTruthy();
  });

  it("the device's window was closed: no error, and it can be opened again", async () => {
    api.get.mockResolvedValue(list([]));
    server();
    device.create.mockRejectedValueOnce(Object.assign(new Error("x"), { name: "NotAllowedError" }));
    renderCard();
    await openAdd();
    typePassword(document.body, "pw");
    fireEvent.click(screen.getByRole("button", { name: C.proof_submit }));
    fireEvent.click(await screen.findByRole("button", { name: C.ready_cta }));
    expect(await screen.findByText(C.added_note)).toBeTruthy();
    expect(screen.queryByText(C.add_failed)).toBeNull();
  });

  it("this device already has one: said, remembered for /login, and the list is read again", async () => {
    api.get.mockResolvedValueOnce(list([])).mockResolvedValue(list([row("Windows")]));
    server();
    device.create.mockRejectedValue(Object.assign(new Error("x"), { name: "InvalidStateError" }));
    renderCard();
    await openAdd();
    typePassword(document.body, "pw");
    fireEvent.click(screen.getByRole("button", { name: C.proof_submit }));
    expect(await screen.findByText(C.already_here)).toBeTruthy();
    expect(await screen.findByTestId("owner-passkey-row")).toBeTruthy();
    expect(kept(PASSKEY_DEVICE_KEY)).toBe("added");
  });

  it("«ביטול» while Google is still answering: the late proof is not sent", async () => {
    api.get.mockResolvedValue(list([], { proofs: ["google"] }));
    renderCard();
    await openAdd();
    const late = google.handlers;
    fireEvent.click(screen.getByRole("button", { name: he.settings.security.common.cancel }));
    late.onIdToken("google-token");
    late.onError(new Error("x"));
    expect(api.post).not.toHaveBeenCalled();
    expect(screen.getByTestId("owner-passkey-add")).toHaveFocus();
  });

  it("left waiting too long: the device is not asked, and she proves herself again", async () => {
    api.get.mockResolvedValue(list([], { proofs: ["google"] }));
    server();
    renderCard();
    await openAdd();
    fireEvent.click(screen.getByTestId("owner-passkey-proof-google"));
    const ready = await screen.findByRole("button", { name: C.ready_cta });
    await waitFor(() => expect(ready).toHaveFocus());
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + 5 * 60_000);
    fireEvent.click(ready);
    expect(await screen.findByText(C.add_failed)).toBeTruthy();
    expect(device.create).not.toHaveBeenCalled();
    expect(screen.getByTestId("owner-passkey-proof-google")).toBeTruthy();
  });

  it("the server refused what the device made: the device is told to forget it", async () => {
    const signalUnknownCredential = vi.fn();
    vi.stubGlobal("PublicKeyCredential", { signalUnknownCredential });
    api.get.mockResolvedValue(list([]));
    api.post.mockResolvedValueOnce({ data: { ticket: "tk", options: { challenge: "c", rp: { id: "site" } } } }).mockRejectedValueOnce(refuse(400, "לא"));
    renderCard();
    await openAdd();
    typePassword(document.body, "pw");
    fireEvent.click(screen.getByRole("button", { name: C.proof_submit }));
    expect(await screen.findByText("לא")).toBeTruthy();
    expect(signalUnknownCredential).toHaveBeenCalledWith({ rpId: "site", credentialId: "cred" });
  });
});

describe("removing a device", () => {
  it("closed until asked, then the proof; the row goes and this session goes on", async () => {
    localStorage.setItem(PASSKEY_DEVICE_KEY, "last");
    api.get.mockResolvedValue(list([row("iPhone")]));
    api.post.mockResolvedValue({ data: { access_token: "new", token_type: "bearer" } });
    renderCard();
    const device = await screen.findByTestId("owner-passkey-row");
    const line = within(device);
    expect(line.queryByText(tpl(C.remove_prompt, { name: "iPhone" }))).toBeNull();
    fireEvent.click(line.getByText(C.remove));
    expect(line.getByText(tpl(C.remove_prompt, { name: "iPhone" }))).toBeTruthy();
    typePassword(device, "pw");
    fireEvent.click(line.getByRole("button", { name: C.remove_submit }));
    expect(await screen.findByText(tpl(C.removed_note, { name: "iPhone" }))).toBeTruthy();
    expect(screen.queryByTestId("owner-passkey-row")).toBeNull();
    expect(api.post).toHaveBeenCalledWith(`/auth/owner-passkey/${uuidFor("iPhone")}/delete`, { password: "pw" });
    expect(kept("token")).toBe("new");
    // The last one is gone: /login must not offer it any more.
    expect(kept(PASSKEY_DEVICE_KEY)).toBeNull();
  });

  it("one of two: this browser may be the other one, so /login keeps offering", async () => {
    localStorage.setItem(PASSKEY_DEVICE_KEY, "added");
    api.get.mockResolvedValue(list([row("iPhone"), row("Windows")]));
    api.post.mockResolvedValue({ data: { access_token: "new" } });
    renderCard();
    const [device] = await screen.findAllByTestId("owner-passkey-row");
    const line = within(device);
    fireEvent.click(line.getByText(C.remove));
    typePassword(device, "pw");
    fireEvent.click(line.getByRole("button", { name: C.remove_submit }));
    await waitFor(() => expect(screen.getAllByTestId("owner-passkey-row")).toHaveLength(1));
    expect(kept(PASSKEY_DEVICE_KEY)).toBe("added");
  });

  it("signed out before the answer came: she stays signed out", async () => {
    api.get.mockResolvedValue(list([row("iPhone")]));
    api.post.mockImplementation(async (url) => {
      if (url.endsWith("/delete")) localStorage.removeItem("token");
      return { data: { access_token: "new" } };
    });
    renderCard();
    fireEvent.click(await screen.findByText(C.remove));
    typePassword(document.body, "pw");
    fireEvent.click(screen.getByRole("button", { name: C.remove_submit }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/auth/logout"));
    expect(kept("token")).toBeNull();
  });

  it("removed already from another device: the list is read again", async () => {
    api.get.mockResolvedValueOnce(list([row("iPhone")])).mockResolvedValue(list([]));
    api.post.mockRejectedValue(refuse(404, "x"));
    renderCard();
    fireEvent.click(await screen.findByText(C.remove));
    typePassword(document.body, "pw");
    fireEvent.click(screen.getByRole("button", { name: C.remove_submit }));
    await waitFor(() => expect(screen.queryByTestId("owner-passkey-row")).toBeNull());
  });

  it("refused: the row and the session stay", async () => {
    api.get.mockResolvedValue(list([row("iPhone")]));
    api.post.mockRejectedValue(refuse(403, "הסיסמה שגויה"));
    renderCard();
    fireEvent.click(await screen.findByText(C.remove));
    typePassword(document.body, "no");
    fireEvent.click(screen.getByRole("button", { name: C.remove_submit }));
    expect(await screen.findByText("הסיסמה שגויה")).toBeTruthy();
    expect(screen.getByTestId("owner-passkey-row")).toBeTruthy();
    expect(kept("token")).toBe("old");
  });
});
