/**
 * MEH-4467: admin.mehamakor.co.il serves the admin screens and the sign-in
 * they need, and nothing else.
 *
 * Behaviour at the middleware boundary. DISCRIMINATION: before this change no
 * host was looked at, so every redirect and noindex case fails; the main
 * domain, staging and look-alike hosts are the controls.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const intl = vi.hoisted(() => vi.fn(() => ({ headers: new Headers(), __intl: true })));
vi.mock("next-intl/middleware", () => ({ default: () => intl }));
vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn() }));

import middleware from "@/middleware";
import { ADMIN_MOVED, adminHostRoute } from "@/lib/admin-host";

const MAIN = "https://mehamakor.co.il";
const ADMIN = "https://admin.mehamakor.co.il";
const ID = "00000001-0000-4000-8000-000000000000";

const open = (host, path, init = {}) =>
  middleware(new NextRequest(`https://${host}${path}`, { ...init, headers: { host } }));

describe("MEH-4467 admin host", () => {
  beforeEach(() => intl.mockClear());

  it.each([
    "/admin",
    "/en/admin",
    "/admin/producers?status=pending",
    `/admin/producers/${ID}/edit`,
    "/login?redirect=%2Fadmin",
    "/en/login",
    "/forgot-password",
    "/reset-password?token=x",
    `/experiences/${ID}?preview=1`,
    `/group-buys/${ID}?preview=1`,
    `/producer/${ID}?preview=1`,
  ])("%s is served here, and never indexed", async (path) => {
    const res = await open("admin.mehamakor.co.il", path);
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });

  it.each([
    ["/", `${ADMIN}/admin`],
    ["/he", `${ADMIN}/admin`],
    ["/en", `${ADMIN}/en/admin`],
    ["/map?city=x", `${MAIN}/map?city=x`],
    ["/some-business", `${MAIN}/some-business`],
    ["/register", `${MAIN}/register`],
    ["/producer/dashboard", `${MAIN}/producer/dashboard`],
    ["/administrator", `${MAIN}/administrator`],
    ["/login/x", `${MAIN}/login/x`],
    [`/experiences/${ID}`, `${MAIN}/experiences/${ID}`],
    ["//evil.example/x", `${MAIN}//evil.example/x`],
  ])("%s goes to %s, temporarily", async (from, to) => {
    const res = await open("admin.mehamakor.co.il", from);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(to);
    expect(intl).not.toHaveBeenCalled();
  });

  it("a <Link> to a public page gets a 404, not a redirect its fetch may not follow", async () => {
    const res = await middleware(new NextRequest("https://admin.mehamakor.co.il/some-business", {
      headers: { host: "admin.mehamakor.co.il", "sec-fetch-dest": "empty" },
    }));
    expect(res.status).toBe(404);
    expect(res.headers.get("location")).toBeNull();
  });

  it("leaves /api alone, so the sign-in and every admin call work", async () => {
    const res = await open("admin.mehamakor.co.il", "/api/auth/login", { method: "POST" });
    expect(res.headers.get("location")).toBeNull();
  });

  it.each(["mehamakor.co.il", "staging.mehamakor.co.il", "localhost:3000", "admin.mehamakor.co.il.evil.example"])(
    "%s still serves its own pages",
    async (host) => {
      const res = await open(host, "/map");
      expect(res.headers.get("location")).toBeNull();
      expect(res.headers.get("x-robots-tag")).toBeNull();
    },
  );
});

describe("MEH-4467 ADMIN_MOVED: when the main domain sends /admin away", () => {
  const go = (host, path, moved) => {
    const u = new URL(path, MAIN);
    return adminHostRoute(host, u.pathname, u.search, moved);
  };

  it("is off, so /admin on the main domain stays until the new address is tried", async () => {
    expect(ADMIN_MOVED).toBe(false);
    const res = await open("mehamakor.co.il", "/admin");
    expect(res.headers.get("location")).toBeNull();
  });

  it.each(["mehamakor.co.il", "www.mehamakor.co.il"])("on: %s sends /admin and only /admin", (host) => {
    expect(go(host, "/admin/producers?status=pending", true)).toEqual({ redirect: `${ADMIN}/admin/producers?status=pending` });
    expect(go(host, "/en/admin", true)).toEqual({ redirect: `${ADMIN}/en/admin` });
    expect(go(host, "/login", true)).toBeNull();
    expect(go(host, "/administrator", true)).toBeNull();
  });

  it("on: staging and local keep /admin, they have no admin address", () => {
    expect(go("staging.mehamakor.co.il", "/admin", true)).toBeNull();
    expect(go("localhost:3000", "/admin", true)).toBeNull();
  });

  it("on: the admin host never sends its own page to itself", () => {
    expect(go("admin.mehamakor.co.il", "/admin", true)).toEqual({ serve: true });
  });
});
