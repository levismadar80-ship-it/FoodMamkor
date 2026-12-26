/**
 * MEH-4467: our own server's backend reads carry the site-server marker, so
 * the backend does not count all visitors' pages as one visitor; nothing else
 * carries the secret.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("server-only", () => ({}));

import { API_URL } from "@/lib/env";
import { serverFetch } from "@/lib/server-fetch";
import { existenceFetch } from "@/lib/existence-lookup";

const SECRET = "e".repeat(64);
const fetchMock = vi.fn();
const sent = () => new Headers(fetchMock.mock.calls[0][1].headers);

describe("backend reads by our own server", () => {
  beforeEach(() => {
    fetchMock.mockReset().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("EDGE_PROXY_SECRET", SECRET);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each([["a page render", serverFetch], ["a middleware check", existenceFetch]])("%s is marked", async (_name, read) => {
    await read(`${API_URL}/producers?limit=1`, { headers: { accept: "application/json" }, next: { revalidate: 60 } });
    expect(sent().get("x-edge-secret")).toBe(SECRET);
    expect(sent().get("x-edge-caller")).toBe("site-server");
    expect(sent().get("accept")).toBe("application/json");
    expect(fetchMock.mock.calls[0][1].next).toEqual({ revalidate: 60 });
    // The secret must not travel on to wherever a redirect points.
    expect(fetchMock.mock.calls[0][1].redirect).toBe("manual");
  });

  it.each([
    ["another host", "https://example.com/producers", {}],
    ["a host that only starts like ours", `${API_URL}.example.com/producers`, {}],
    ["a write", `${API_URL}/producer-claim/preview`, { method: "POST" }],
  ])("%s never gets the secret", async (_name, url, init) => {
    await serverFetch(url, init);
    expect(sent().get("x-edge-secret")).toBeNull();
  });

  it("without a configured secret the read is unchanged", async () => {
    vi.stubEnv("EDGE_PROXY_SECRET", "");
    await serverFetch(`${API_URL}/producers`);
    expect(fetchMock.mock.calls[0][1].headers).toBeUndefined();
  });
});
