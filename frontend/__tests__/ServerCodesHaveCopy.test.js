/**
 * Codes and label keys the server owns reach the frontend through the
 * generated lib/server-constants.json (scripts/shared_constants.py). A code the
 * server adds lands here on the next regeneration, so every one must already
 * have its words in both locales, or next-intl throws a missing-message error
 * where the old hand list would have shown the fallback (03/12/2026).
 */
import { describe, it, expect } from "vitest";
import SHARED from "@/lib/server-constants.json";
import he from "../messages/he.json";
import en from "../messages/en.json";
import { rootClientMessages } from "@/lib/client-messages";
import { sitePageLabel } from "@/lib/site-pages";

const at = (msgs, dotted) => dotted.split(".").reduce((o, k) => o?.[k], msgs);
const missing = (namespace, keys) =>
  [he, en].flatMap((msgs, i) =>
    keys.filter((k) => typeof at(msgs, `${namespace}.${k}`) !== "string").map((k) => `${["he", "en"][i]}:${namespace}.${k}`),
  );

describe("server-owned codes have copy in both locales", () => {
  it("password failure codes → auth.passwordValidation", () => {
    expect(SHARED.password_failure_codes.length).toBeGreaterThan(0);
    expect(missing("auth.passwordValidation", SHARED.password_failure_codes)).toEqual([]);
  });

  it("event categories → events.categories", () => {
    expect(missing("events.categories", SHARED.event_categories.map(([, k]) => k))).toEqual([]);
  });

  it("experience categories → events.experience_categories, one chip per value", () => {
    const pairs = SHARED.experience_categories;
    expect(missing("events.experience_categories", pairs.map(([, k]) => k))).toEqual([]);
    // The server table also maps legacy English keys; a second alias for one
    // value would show two chips for it.
    expect(new Set(pairs.map(([v]) => v)).size).toBe(pairs.length);
  });

  it("chat site pages → a name, which every page's own messages carry", () => {
    const keys = Object.values(SHARED.site_pages).map(sitePageLabel);
    const sent = [he, en].map(rootClientMessages);
    expect(sent.flatMap((msgs) => keys.filter((k) => typeof at(msgs, k) !== "string" || !at(msgs, k)))).toEqual([]);
  });
});
