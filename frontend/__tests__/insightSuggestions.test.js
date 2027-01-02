import { describe, it, expect } from "vitest";
import { buildSuggestions, MAX_SUGGESTIONS, suggestionHint } from "@/lib/insight-suggestions";

// MEH-4614 — «הצעות בשבילכם»: each rule fires on its own numbers only, small
// numbers fire nothing, and at most three show, in rule order.
const w = (last_30d) => ({ last_7d: 0, last_30d, total: last_30d });
const base = {
  profile_views: w(0),
  whatsapp_clicks: w(0),
  contact_clicks: w(0),
  total_reviews: 2,
  traffic_sources: { last_7d: [], last_30d: [] },
  agent_appearances: { last_7d: { shown: 0, opened: 0, assistants: [] }, last_30d: { shown: 0, opened: 0, assistants: [] } },
  search_terms: { this_month: [], last_month: [] },
};
const ids = (a, o) => buildSuggestions({ ...base, ...a }, o).map((s) => s.id);

describe("buildSuggestions", () => {
  it("is empty for a missing payload and for small numbers", () => {
    expect(buildSuggestions(null)).toEqual([]);
    expect(ids({ profile_views: w(5) }, { canShare: true })).toEqual([]);
  });

  it("no contacts after many views", () => {
    const [s] = buildSuggestions({ ...base, profile_views: w(40) });
    expect(s).toEqual({ id: "no_contacts", values: { views: 40 }, action: "edit", count: 40 });
    expect(ids({ profile_views: w(40), whatsapp_clicks: w(1) })).not.toContain("no_contacts");
  });

  it("a search that shows the business often but is rarely opened, never a rare term", () => {
    const search_terms = {
      this_month: [
        { term: "לבנה", rare: true },
        { term: "גבינות", shown: 30, clicked: 1, contacted: 0 },
      ],
      last_month: [],
    };
    const [s] = buildSuggestions({ ...base, search_terms });
    expect(s).toEqual({ id: "search_few_clicks", values: { term: "גבינות", shown: 30 }, action: "edit", count: 30 });
    search_terms.this_month[1].clicked = 5;
    expect(ids({ search_terms })).toEqual([]);
  });

  it("AI assistants showed the business and never opened it", () => {
    const agent_appearances = { last_30d: { shown: 12, opened: 0, assistants: [] } };
    expect(ids({ agent_appearances })).toEqual(["ai_not_opened"]);
    agent_appearances.last_30d.opened = 1;
    expect(ids({ agent_appearances })).toEqual([]);
  });

  it("share only when the page can share and no visit came from a shared link", () => {
    const a = { profile_views: w(15), whatsapp_clicks: w(1) };
    expect(ids(a, { canShare: true })).toEqual(["share_link"]);
    expect(ids(a)).toEqual([]);
    expect(ids({ ...a, traffic_sources: { last_30d: [{ key: "share", count: 2 }] } }, { canShare: true })).toEqual([]);
  });

  it("ask for reviews once people got in touch and none exist", () => {
    expect(ids({ contact_clicks: w(3), total_reviews: 0 })).toEqual(["ask_reviews"]);
    expect(ids({ contact_clicks: w(3), total_reviews: 1 })).toEqual([]);
  });

  it("a hidden one stays away until its number doubled, and the next takes its place", () => {
    const a = { profile_views: w(40), total_reviews: 0, agent_appearances: { last_30d: { shown: 20, opened: 0, assistants: [] } } };
    const hints = [suggestionHint(buildSuggestions({ ...base, ...a })[0])];
    expect(hints).toEqual(["insight:no_contacts:40"]);
    expect(ids({ ...a, profile_views: w(79) }, { hints })).toEqual(["ai_not_opened"]);
    expect(ids({ ...a, profile_views: w(80) }, { hints })).toEqual(["no_contacts", "ai_not_opened"]);
  });

  it("keeps at most three, in rule order", () => {
    const all = buildSuggestions(
      {
        ...base,
        profile_views: w(50),
        total_reviews: 0,
        agent_appearances: { last_30d: { shown: 20, opened: 0, assistants: [] } },
        search_terms: { this_month: [{ term: "דבש", shown: 40, clicked: 0, contacted: 0 }] },
      },
      { canShare: true },
    );
    expect(all.map((s) => s.id)).toEqual(["no_contacts", "search_few_clicks", "ai_not_opened"]);
    expect(all).toHaveLength(MAX_SUGGESTIONS);
  });
});
