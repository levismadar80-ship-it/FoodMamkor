import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { reportSearchImpressions, resetSearchImpressions } from "@/lib/search-impressions";
import { searchTermTag } from "@/lib/contact-tracking";

// MEH-4613 — the browser reports which businesses a search showed, once per
// business and term, and a card link's `?st=` comes back as the term.
describe("reportSearchImpressions", () => {
  let fetchMock;
  beforeEach(() => {
    resetSearchImpressions();
    fetchMock = vi.fn(() => Promise.resolve({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  const bodyOf = (call) => JSON.parse(call[1].body);

  it("sends the term and the ids once, then only new ids", () => {
    reportSearchImpressions("  גבינות ", [{ id: "a" }, { id: "b" }]);
    reportSearchImpressions("גבינות", [{ id: "a" }, { id: "b" }, { id: "c" }]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/producers/search-impressions");
    expect(fetchMock.mock.calls[0][1].keepalive).toBe(true);
    expect(bodyOf(fetchMock.mock.calls[0])).toEqual({ search_term: "גבינות", producer_ids: ["a", "b"] });
    expect(bodyOf(fetchMock.mock.calls[1]).producer_ids).toEqual(["c"]);
  });

  it("sends nothing without a term of two letters or more", () => {
    reportSearchImpressions("", [{ id: "a" }]);
    reportSearchImpressions("א", [{ id: "a" }]);
    reportSearchImpressions(null, [{ id: "a" }]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends a long term whole, and not at all past what the server takes", () => {
    const long = `${"Goat ש ".repeat(9)}050-1234567`;
    reportSearchImpressions(long, [{ id: "a" }]);
    reportSearchImpressions("ש".repeat(500), [{ id: "a" }]);
    reportSearchImpressions("ש".repeat(501), [{ id: "a" }]);
    expect(fetchMock.mock.calls.map((c) => bodyOf(c).search_term)).toEqual([long, "ש".repeat(500)]);
  });

  it("splits a long list into batches of 60", () => {
    reportSearchImpressions("דבש", Array.from({ length: 130 }, (_, i) => ({ id: `p${i}` })));
    expect(fetchMock.mock.calls.map((c) => bodyOf(c).producer_ids.length)).toEqual([60, 60, 10]);
  });
});

describe("searchTermTag", () => {
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("reads ?st= from the address", () => {
    window.history.replaceState(null, "", "/p/galil?from=producers-index&st=%D7%92%D7%91%D7%99%D7%A0%D7%95%D7%AA");
    expect(searchTermTag()).toBe("גבינות");
  });

  it("is null without a tag or with one letter", () => {
    window.history.replaceState(null, "", "/p/galil?from=home");
    expect(searchTermTag()).toBeNull();
    window.history.replaceState(null, "", "/p/galil?st=a");
    expect(searchTermTag()).toBeNull();
  });
});
