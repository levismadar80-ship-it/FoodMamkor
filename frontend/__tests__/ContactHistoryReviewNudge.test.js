// MEH-4092: which business the home «איך היה אצל X?» card asks about.
// Behaviour only: write through the real helpers, read back through them.
import { describe, it, expect, beforeEach } from "vitest";
import {
  recordContact,
  pickReviewNudge,
  dismissReviewNudge,
  HISTORY_KEY,
  MAX_HISTORY,
  NUDGE_MIN_DAYS,
  NUDGE_MAX_DAYS,
} from "@/lib/contact-history";
import { trackContactClick, markWhatsAppClickedLocal, trackChannelClick } from "@/lib/contact-tracking";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 1, 10, 0, 0);

beforeEach(() => {
  localStorage.clear();
  globalThis.fetch = () => Promise.resolve({ ok: true });
});

describe("pickReviewNudge — 0 / 1 / many contacts", () => {
  it("returns null when nothing was contacted", () => {
    expect(pickReviewNudge(NOW)).toBeNull();
  });

  it("returns the one business contacted 3 days ago", () => {
    recordContact("p1", NOW - 3 * DAY);
    expect(pickReviewNudge(NOW)).toBe("p1");
  });

  it("returns the newest eligible business when several were contacted", () => {
    recordContact("old", NOW - 10 * DAY);
    recordContact("mid", NOW - 5 * DAY);
    recordContact("fresh", NOW - 1 * DAY); // too fresh to ask yet
    expect(pickReviewNudge(NOW)).toBe("mid");
  });
});

describe("pickReviewNudge — the 2..14 day window", () => {
  it("does not ask before the minimum days have passed", () => {
    recordContact("p1", NOW - (NUDGE_MIN_DAYS * DAY - 1000));
    expect(pickReviewNudge(NOW)).toBeNull();
  });

  it("asks on the minimum day and on the maximum day", () => {
    recordContact("p1", NOW - NUDGE_MIN_DAYS * DAY);
    expect(pickReviewNudge(NOW)).toBe("p1");
    localStorage.clear();
    recordContact("p2", NOW - NUDGE_MAX_DAYS * DAY);
    expect(pickReviewNudge(NOW)).toBe("p2");
  });

  it("stops asking after the maximum days", () => {
    recordContact("p1", NOW - (NUDGE_MAX_DAYS * DAY + 1000));
    expect(pickReviewNudge(NOW)).toBeNull();
  });
});

describe("dismissReviewNudge — closed for good", () => {
  it("never asks about a dismissed business again, and moves to the next one", () => {
    recordContact("a", NOW - 6 * DAY);
    recordContact("b", NOW - 3 * DAY);
    expect(pickReviewNudge(NOW)).toBe("b");
    dismissReviewNudge("b");
    expect(pickReviewNudge(NOW)).toBe("a");
    dismissReviewNudge("a");
    expect(pickReviewNudge(NOW)).toBeNull();
  });

  it("a new contact with a dismissed business does not bring it back", () => {
    recordContact("a", NOW - 6 * DAY);
    dismissReviewNudge("a");
    recordContact("a", NOW - 3 * DAY);
    expect(pickReviewNudge(NOW)).toBeNull();
  });
});

describe("recordContact — a repeat contact", () => {
  it("keeps the first contact time inside the window (the review form re-sends the click)", () => {
    recordContact("p1", NOW - 5 * DAY);
    recordContact("p1", NOW);
    expect(pickReviewNudge(NOW)).toBe("p1");
  });

  it("starts a new contact once the old one is past the window", () => {
    recordContact("p1", NOW - 30 * DAY);
    recordContact("p1", NOW - 3 * DAY);
    expect(pickReviewNudge(NOW)).toBe("p1");
  });
});

describe("recordContact — storage shape", () => {
  it("keeps one entry per business, newest first, capped", () => {
    for (let i = 0; i < MAX_HISTORY + 3; i += 1) recordContact(`p${i}`, NOW - 3 * DAY + i);
    recordContact("p4", NOW - 3 * DAY + 100);
    const stored = JSON.parse(localStorage.getItem(HISTORY_KEY));
    expect(stored).toHaveLength(MAX_HISTORY);
    expect(stored[0].id).toBe(`p${MAX_HISTORY + 2}`);
    expect(stored.filter((e) => e.id === "p4")).toHaveLength(1);
  });

  it("survives a corrupt stored value", () => {
    localStorage.setItem(HISTORY_KEY, "{not json");
    expect(pickReviewNudge(NOW)).toBeNull();
    recordContact("p1", NOW - 3 * DAY);
    expect(pickReviewNudge(NOW)).toBe("p1");
  });
});

describe("every contact channel records the contact", () => {
  it("a WhatsApp tap records it", () => {
    markWhatsAppClickedLocal("wa1");
    const stored = JSON.parse(localStorage.getItem(HISTORY_KEY));
    expect(stored[0].id).toBe("wa1");
  });

  it("a WhatsApp tap on an organizer / host page records it", () => {
    trackChannelClick("org1", "whatsapp");
    const stored = JSON.parse(localStorage.getItem(HISTORY_KEY));
    expect(stored[0].id).toBe("org1");
  });

  it("a phone / email / website tap records it", () => {
    trackContactClick("ph1", "phone");
    const stored = JSON.parse(localStorage.getItem(HISTORY_KEY));
    expect(stored[0].id).toBe("ph1");
  });
});
