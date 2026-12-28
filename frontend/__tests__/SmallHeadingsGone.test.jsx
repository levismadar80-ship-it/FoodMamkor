// @vitest-environment jsdom
/**
 * Module:   SmallHeadingsGone.test
 * Purpose:  MEH-4467 — a small line above a page's heading stays only when it
 *           adds a fact. The hub hero (/events, /experiences, /group-buys,
 *           /rescue) printed «קרוב לבית» on all four; nothing sits above its
 *           h1 now. The sign-in, sign-up and /join steps headings name what
 *           they are, and one word («הרשמה») names signing up everywhere.
 * Related:  components/HubShell.jsx, messages/{he,en}.json
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import he from "../messages/he.json";
import en from "../messages/en.json";

vi.mock("@/components/ListingHubTabs", () => ({ default: () => null }));

import HubShell from "@/components/HubShell";

describe("small headings above headings (MEH-4467)", () => {
  it("the hub hero shows no text above its h1", () => {
    const { container } = render(<HubShell active="events" title="כותרת" subtitle="משנה" {...{ eyebrow: "קרוב לבית" }} />);
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(h1.previousElementSibling).toBeNull();
    expect(container.textContent).not.toContain("קרוב לבית");
  });

  it.each([["he", he, "הרשמה"], ["en", en, "Sign up"]])("%s: heading, button and the link from sign-in say one word", (_l, m, word) => {
    const { heading, actions } = m.auth.register.consumer;
    expect(heading).toContain(word);
    expect(actions.submit).toBe(word);
    expect(m.auth.login.register_cta).toContain(word);
  });
});
