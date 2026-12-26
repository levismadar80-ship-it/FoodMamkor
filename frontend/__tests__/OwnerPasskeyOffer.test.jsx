/**
 * MEH-4467 — the offer on the dashboard home: who sees it, that the page can
 * wait for the answer (`ready`), and that «לא עכשיו» and «להפעיל» end it.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { SWRConfig } from "swr";
import he from "../messages/he.json";
import { renderHe } from "./helpers/render-with-he";
import { uuidFor } from "./helpers/contract-row";
import OwnerPasskeyOffer, { OFFER_WAIT_MS, PASSKEY_OFFER_KEY, usePasskeyOffer } from "@/components/producer/OwnerPasskeyOffer";

const api = vi.hoisted(() => ({ get: vi.fn() }));
const support = vi.hoisted(() => ({ on: true }));
vi.mock("@/lib/api", () => ({ default: api }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: { id: 7, role: "producer" }, loading: false }) }));
vi.mock("@/lib/webauthn", () => ({ passkeysSupported: () => support.on }));

/** What the browser kept. @param {string} key */
// eslint-disable-next-line no-restricted-syntax -- a test reading what the screen stored, nothing on screen
const kept = (key) => localStorage.getItem(key);

const C = he.dashboard.producer.passkey_offer;
const answer = (extra = {}) => ({ data: { enabled: true, passkeys: [], proofs: ["password"], ...extra } });
const device = { id: uuidFor("a"), name: "iPhone", created_at: "2026-12-20T10:00:00Z", last_used_at: null, synced: false };

function Home() {
  const offer = usePasskeyOffer();
  return (
    <>
      <p data-testid="ready">{String(offer.ready)}</p>
      {offer.show && <OwnerPasskeyOffer onClose={offer.close} />}
    </>
  );
}
const renderHome = () =>
  renderHe(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <Home />
    </SWRConfig>,
  );
const isReady = () => waitFor(() => expect(screen.getByTestId("ready").textContent).toBe("true"));

beforeEach(() => {
  api.get.mockReset().mockResolvedValue(answer());
  support.on = true;
  localStorage.clear();
});

describe("the offer to sign in without a password", () => {
  it("no device yet: offered, and leads to the security settings", async () => {
    renderHome();
    expect(screen.getByTestId("ready").textContent).toBe("false");
    const cta = await screen.findByRole("link", { name: C.cta });
    expect(cta.getAttribute("href")).toMatch(/\/settings\?tab=security$/);
  });

  it.each([
    ["the switch is off", answer({ enabled: false })],
    ["a device is there", answer({ passkeys: [device] })],
    ["nothing to prove herself with", answer({ proofs: [] })],
  ])("not offered: %s", async (_why, value) => {
    api.get.mockResolvedValue(value);
    renderHome();
    await isReady();
    expect(screen.queryByTestId("passkey-offer")).toBeNull();
  });

  it("a failed read lets the page draw, without the offer", async () => {
    api.get.mockRejectedValue(Object.assign(new Error("x"), { response: { status: 500 } }));
    renderHome();
    await isReady();
    expect(screen.queryByTestId("passkey-offer")).toBeNull();
  });

  it("no answer in a second: the page draws, and a late answer does not push it", async () => {
    vi.useFakeTimers();
    let answerNow = /** @type {(value: unknown) => void} */ (() => {});
    api.get.mockReturnValue(new Promise((resolve) => { answerNow = resolve; }));
    renderHome();
    await act(() => vi.advanceTimersByTimeAsync(OFFER_WAIT_MS - 50));
    expect(screen.getByTestId("ready").textContent).toBe("false");
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(screen.getByTestId("ready").textContent).toBe("true");
    await act(async () => { answerNow(answer()); await vi.advanceTimersByTimeAsync(50); });
    expect(screen.queryByTestId("passkey-offer")).toBeNull();
    expect(kept(PASSKEY_OFFER_KEY)).toBeNull();
    vi.useRealTimers();
  });

  it("a browser that cannot: nothing is asked", () => {
    support.on = false;
    renderHome();
    expect(screen.getByTestId("ready").textContent).toBe("true");
    expect(api.get).not.toHaveBeenCalled();
  });

  it.each([["link", C.cta], ["button", he.dashboard.producer.orders.intro.later]])("%s «%s» ends it for this browser", async (role, name) => {
    const view = renderHome();
    fireEvent.click(await screen.findByRole(role, { name }));
    expect(screen.queryByTestId("passkey-offer")).toBeNull();
    expect(kept(PASSKEY_OFFER_KEY)).toBe("1");
    view.unmount();
    api.get.mockClear();
    renderHome();
    expect(screen.getByTestId("ready").textContent).toBe("true");
    expect(api.get).not.toHaveBeenCalled();
  });
});
