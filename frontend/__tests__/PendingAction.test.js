import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { consumePendingAction } from "@/lib/pending-action";

const KEY = "pending_action";
const TYPE = "save:recipe";
const ID = "11111111-1111-4111-8111-111111111111";
const NOW = 2_000_000;
const TTL = 30 * 60 * 1000;
const action = { scrollY: 24, data: { draft: "fixture" } };

function storeIntent(fields = {}) {
  sessionStorage.setItem(KEY, JSON.stringify({
    type: TYPE,
    producerId: ID,
    ...action,
    ...fields,
  }));
}

function readStoredIntent() {
  // eslint-disable-next-line no-restricted-syntax -- test-only assertion of one-shot storage consumption; this file never renders a page
  return sessionStorage.getItem(KEY);
}

beforeEach(() => sessionStorage.clear());
afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
});

describe("consumePendingAction — one-shot freshness", () => {
  it("consumes a legacy intent even if the clock advances on every read", () => {
    storeIntent();
    let tick = NOW;
    vi.spyOn(Date, "now").mockImplementation(() => tick++);

    expect(consumePendingAction(TYPE, ID)).toEqual(action);
    expect(readStoredIntent()).toBeNull();
    expect(consumePendingAction(TYPE, ID)).toBeNull();
  });

  it.each([
    { label: "a fresh intent", at: NOW },
    { label: "one millisecond before expiration", at: NOW - TTL + 1 },
    { label: "a legacy null timestamp", at: null },
  ])("accepts $label exactly once", ({ at }) => {
    vi.spyOn(Date, "now").mockReturnValue(NOW);
    storeIntent({ at });
    expect(consumePendingAction(TYPE, ID)).toEqual(action);
    expect(readStoredIntent()).toBeNull();
    expect(consumePendingAction(TYPE, ID)).toBeNull();
  });

  it.each([
    { label: "exactly at expiration", at: NOW - TTL },
    { label: "past expiration", at: NOW - TTL - 1 },
    { label: "from the future", at: NOW + 1 },
    { label: "with a malformed timestamp", at: "not-a-timestamp" },
  ])("rejects and removes a matched intent $label", ({ at }) => {
    vi.spyOn(Date, "now").mockReturnValue(NOW);
    storeIntent({ at });
    expect(consumePendingAction(TYPE, ID)).toBeNull();
    expect(readStoredIntent()).toBeNull();
  });

  it("does not consume another action or item's intent", () => {
    vi.spyOn(Date, "now").mockReturnValue(NOW);
    storeIntent({ at: NOW });
    expect(consumePendingAction("updates", ID)).toBeNull();
    expect(consumePendingAction(TYPE, "22222222-2222-4222-8222-222222222222")).toBeNull();
    expect(readStoredIntent()).not.toBeNull();
    expect(consumePendingAction(TYPE, ID)).toEqual(action);
    expect(readStoredIntent()).toBeNull();
  });
});
