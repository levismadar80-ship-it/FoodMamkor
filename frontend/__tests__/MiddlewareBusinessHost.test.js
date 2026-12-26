/**
 * MEH-4467: business.mehamakor.co.il is an address, not a second site. Every
 * page request on it gets a temporary redirect to the main domain.
 *
 * Behaviour at the middleware boundary. DISCRIMINATION: before this change no
 * host was looked at, so every redirect case fails; the main-domain, staging
 * and look-alike cases are the controls that stop "redirect everything" or
 * "redirect any host that contains the name" from passing.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const intl = vi.hoisted(() => vi.fn(() => ({ headers: new Headers(), __intl: true })));
vi.mock("next-intl/middleware", () => ({ default: () => intl }));
vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn() }));

import middleware from "@/middleware";

const MAIN = "https://mehamakor.co.il";

function req(host, path, init = {}) {
  return new NextRequest(`https://${host}${path}`, { ...init, headers: { host, ...init.headers } });
}

describe("MEH-4467 business host", () => {
  beforeEach(() => intl.mockClear());

  it.each([
    ["the bare address", "/", "/join"],
    ["the English address", "/en", "/en/join"],
    ["the Hebrew prefix", "/he", "/join"],
    ["a campaign link", "/?utm_source=flyer", "/join?utm_source=flyer"],
    ["login", "/login", "/login"],
    ["the dashboard, with its query", "/producer/dashboard?tab=orders", "/producer/dashboard?tab=orders"],
    ["a claim link", "/claim/aaa.bbb.ccc", "/claim/aaa.bbb.ccc"],
    ["a path that looks like a host", "//evil.example/x", "//evil.example/x"],
  ])("%s goes to the main domain, temporarily", async (_label, from, to) => {
    const res = await middleware(req("business.mehamakor.co.il", from));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(`${MAIN}${to}`);
    expect(new URL(res.headers.get("location")).host).toBe("mehamakor.co.il");
    expect(intl).not.toHaveBeenCalled();
  });

  it("reads the host in any case and with a port", async () => {
    const res = await middleware(req("Business.Mehamakor.co.il:443", "/"));
    expect(res.headers.get("location")).toBe(`${MAIN}/join`);
  });

  it("leaves /api alone, so a POST never loses its body to a redirect", async () => {
    const res = await middleware(req("business.mehamakor.co.il", "/api/auth/login", { method: "POST" }));
    expect(res.headers.get("location")).toBeNull();
  });

  it.each(["mehamakor.co.il", "staging.mehamakor.co.il", "localhost:3000", "business.mehamakor.co.il.evil.example", "xbusiness.mehamakor.co.il"])(
    "%s is served as before",
    async (host) => {
      const res = await middleware(req(host, "/"));
      expect(res.headers.get("location")).toBeNull();
      expect(intl).toHaveBeenCalledTimes(1);
    },
  );
});
