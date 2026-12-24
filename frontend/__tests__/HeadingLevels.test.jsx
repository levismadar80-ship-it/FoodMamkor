/**
 * MEH-4467: under a page title (h1) the next heading is an h2, never an h3.
 * This file holds the rule of GuideBlocks. The pages themselves are held by
 * GuideJumpNav (every guide), AboutProcessSeeds and JoinFeatures.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";

vi.mock("@/i18n/navigation", () => ({ Link: ({ children, ...p }) => <a {...p}>{children}</a> }));

import { GuideBlocks } from "@/components/GuideArticle";

afterEach(cleanup);
const tags = (blocks) =>
  [...render(<GuideBlocks blocks={blocks} />).container.querySelectorAll("h1,h2,h3,h4")].map((h) => h.tagName);

describe("guide body: no skipped heading level", () => {
  it("parts of a guide with no h2 are h2", () => {
    expect(tags([{ type: "h3", text: "1. א", id: "section-1" }, { type: "p", text: "ב" }, { type: "h3", text: "ג" }])).toEqual(["H2", "H2"]);
  });
  it("parts under an h2 stay h3", () => {
    expect(tags([{ type: "h2", text: "א" }, { type: "h3", text: "ב" }])).toEqual(["H2", "H3"]);
  });
});
