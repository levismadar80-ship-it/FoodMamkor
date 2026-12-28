/**
 * Module:  session-verdict.test
 * Purpose: MEH-2467 — which answers count as OUR server ending the session.
 *          The cases go through the real http-client, so the body has the
 *          shape the app sees, not one a mock chose.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createClient } from "@/lib/http-client";
import { isSessionVerdict } from "@/lib/session-verdict";

const HTML = "<!DOCTYPE html><title>Vercel Security Checkpoint</title>";

async function errorFor(status, body, type) {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(body, { status, headers: { "content-type": type } }),
    ),
  );
  return createClient({ baseURL: "http://localhost/api" })
    .get("/auth/me")
    .then(
      () => {
        throw new Error("expected a rejection");
      },
      (err) => err,
    );
}

afterEach(() => vi.unstubAllGlobals());

describe("isSessionVerdict", () => {
  it.each([
    [401, '{"detail":"expired"}', "application/json", true],
    [403, '{"detail":"blocked"}', "application/json", true],
    [403, '{"detail":{"code":"account_blocked"}}', "application/json", true],
    [401, HTML, "text/html", false],
    [403, HTML, "text/html", false],
    [403, "", "text/plain", false],
    [401, "{}", "application/json", false],
    [403, '{"error":{"code":"403"}}', "application/json", false],
    [404, '{"detail":"missing"}', "application/json", false],
    [500, '{"detail":"down"}', "application/json", false],
  ])("%i with body %s (%s) → %s", async (status, body, type, expected) => {
    const err = await errorFor(status, body, type);
    expect(err.response.status).toBe(status);
    expect(isSessionVerdict(err)).toBe(expected);
  });

  it("a request that got no answer is not a verdict", () => {
    expect(isSessionVerdict(new Error("network"))).toBe(false);
  });
});
