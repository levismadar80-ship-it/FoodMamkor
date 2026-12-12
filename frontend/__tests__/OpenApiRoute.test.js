// @ts-check
/**
 * MEH-2109 (ora phase 1): /openapi.json passes the backend's public spec
 * through as JSON, and answers a JSON 503 (not an HTML error page) when the
 * API is down. DISCRIMINATION: without the route there is nothing to import;
 * the failure case stops "always 200".
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

/** @type {string[]} */
const urls = [];
/** @type {() => Promise<Response>} */
let answer = async () => new Response("{}");
vi.mock("server-only", () => ({}));
vi.mock("@/lib/server-fetch", () => ({
  serverFetch: (url) => {
    urls.push(String(url));
    return answer();
  },
}));

import { GET } from "@/app/openapi.json/route";

describe("/openapi.json", () => {
  beforeEach(() => {
    urls.length = 0;
  });

  it("serves the backend's public spec as JSON", async () => {
    const spec = JSON.stringify({ openapi: "3.1.0", paths: { "/categories": {} } });
    answer = async () => new Response(spec, { status: 200 });
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(await res.text()).toBe(spec);
    expect(urls[0]).toMatch(/\/openapi-public\.json$/);
  });

  it.each([
    ["an error status", () => { answer = async () => new Response("x", { status: 502 }); }],
    ["a network failure", () => { answer = () => Promise.reject(new Error("down")); }],
  ])("answers a JSON 503 on %s", async (_l, arrange) => {
    arrange();
    const res = await GET();
    expect(res.status).toBe(503);
    expect((await res.json()).detail).toMatch(/unavailable/);
  });
});
