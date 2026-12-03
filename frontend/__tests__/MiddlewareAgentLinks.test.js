/**
 * MEH-2109 — the home page answers with the agent Link header (Markdown twin,
 * llms.txt, sitemap, ARD, API catalog) next to next-intl's own hreflang Link.
 * Set in next.config headers() first, it was replaced by next-intl's Link on
 * "/" (measured on a local build, 03/12): the middleware appends it instead.
 * Runs the real middleware; next-intl is stubbed with a response that carries
 * an hreflang Link, as the real one does.
 */
import { describe, it, expect, vi } from "vitest";

const HREFLANG = '<https://mehamakor.co.il/>; rel="alternate"; hreflang="he"';
vi.mock("next-intl/middleware", () => ({
  default: () => () => ({ headers: new Headers({ Link: HREFLANG }) }),
}));
vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn() }));

import middleware from "@/middleware";
import { AGENT_LINKS } from "@/lib/agent-links.cjs";

const requestFor = (pathname) => ({
  nextUrl: { pathname, clone() { return { pathname }; } },
  url: `https://mehamakor.co.il${pathname}`,
  headers: new Map(),
});

describe("agent Link header (MEH-2109)", () => {
  it.each(["/", "/he", "/en"])("%s keeps next-intl's hreflang and adds the agent links", async (path) => {
    const link = (await middleware(requestFor(path))).headers.get("link");
    expect(link).toContain(HREFLANG);
    expect(link).toContain(AGENT_LINKS);
  });

  it("control: another page gets only next-intl's Link", async () => {
    global.fetch = vi.fn(async () => ({ ok: true, status: 200, headers: { get: () => null } }));
    const link = (await middleware(requestFor("/about"))).headers.get("link");
    expect(link).toBe(HREFLANG);
  });
});
