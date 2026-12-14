// @ts-check
/**
 * MEH-4637: /revalidate.json refreshes the producers tag only for a caller
 * with the shared secret. DISCRIMINATION: a route that skipped the secret
 * check would answer 200 to the wrong-secret case; one that passed any tag
 * through would call revalidateTag in the bad-tag case.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/** @type {Array<[string, unknown]>} */
const calls = [];
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  revalidateTag: (tag, profile) => calls.push([tag, profile]),
}));

import { POST } from "@/app/revalidate.json/route";

/**
 * @param {unknown} body
 * @param {string} [secret]
 */
function req(body, secret) {
  /** @type {Record<string, string>} */
  const headers = { "content-type": "application/json" };
  if (secret !== undefined) headers["x-revalidate-secret"] = secret;
  return new Request("https://site.test/revalidate.json", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

describe("/revalidate.json", () => {
  beforeEach(() => {
    calls.length = 0;
    process.env.REVALIDATE_SECRET = "s3cret-value";
  });
  afterEach(() => {
    delete process.env.REVALIDATE_SECRET;
  });

  it("refreshes the producers tag at once for the right secret", async () => {
    const res = await POST(req({ tags: ["producers"] }, "s3cret-value"));
    expect(res.status).toBe(200);
    expect(calls).toEqual([["producers", { expire: 0 }]]);
  });

  it.each([
    ["a wrong secret", "wrong-value!", 401],
    ["no secret header", undefined, 401],
  ])("refuses %s", async (_name, secret, status) => {
    const res = await POST(req({ tags: ["producers"] }, secret));
    expect(res.status).toBe(status);
    expect(calls).toEqual([]);
  });

  it.each([
    ["a tag outside the list", { tags: ["users"] }],
    ["no tags", { tags: [] }],
    ["no body field", {}],
    ["one good tag next to a bad one", { tags: ["producers", "users"] }],
  ])("refuses %s", async (_name, body) => {
    const res = await POST(req(body, "s3cret-value"));
    expect(res.status).toBe(400);
    expect(calls).toEqual([]);
  });

  it("refuses a body that is not JSON", async () => {
    const bad = new Request("https://site.test/revalidate.json", {
      method: "POST",
      headers: { "x-revalidate-secret": "s3cret-value" },
      body: "{not json",
    });
    const res = await POST(bad);
    expect(res.status).toBe(400);
    expect(calls).toEqual([]);
  });

  it("answers 503 when the secret is not configured", async () => {
    delete process.env.REVALIDATE_SECRET;
    const res = await POST(req({ tags: ["producers"] }, ""));
    expect(res.status).toBe(503);
    expect(calls).toEqual([]);
  });
});
