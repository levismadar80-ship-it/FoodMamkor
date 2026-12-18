import { expect, test, type BrowserContext, type Route } from "@playwright/test";
import { guardFakeToken401 } from "./_unstubbed-me-guard";

async function install() {
  let handle: ((route: Route) => Promise<void>) | undefined;
  await guardFakeToken401({
    route: async (_match: unknown, callback: (route: Route) => Promise<void>) => { handle = callback; },
  } as unknown as BrowserContext, "synthetic.spec.ts");
  if (!handle) throw new Error("guard did not install a context route");
  return handle;
}

function syntheticRoute(
  path: string,
  status: number,
  method = "GET",
  failure?: "fetch" | "fulfill",
  auth = "Bearer fixture-token",
  disposeFailure?: Error,
  bodyFailure?: Error,
) {
  const calls = {
    fetch: [] as unknown[],
    fulfilled: [] as Array<{ status?: number; headers?: Record<string, string>; body?: Buffer; response?: unknown }>,
    bodyReads: 0,
    disposed: 0,
    fallback: 0,
    aborted: 0,
  };
  const request = {
    headers: () => ({ authorization: auth }),
    url: () => new URL(path, "https://example.invalid").href,
    method: () => method,
  };
  const response = {
    status: () => status,
    headers: () => ({ location: "/next", "content-encoding": "gzip", "content-length": "800", "transfer-encoding": "chunked", "content-type": "application/octet-stream" }),
    body: async () => {
      calls.bodyReads += 1;
      if (bodyFailure) throw bodyFailure;
      return status === 204 ? Buffer.alloc(0) : Buffer.from([0, 128, 255]);
    },
    dispose: async () => {
      calls.disposed += 1;
      if (disposeFailure) throw disposeFailure;
    },
  };
  const route = {
    request: () => request,
    fetch: async (options: unknown) => {
      calls.fetch.push(options);
      if (failure === "fetch") throw new Error("synthetic network failure");
      return response;
    },
    fulfill: async (options: typeof calls.fulfilled[number]) => {
      calls.fulfilled.push(options);
      if (failure === "fulfill") throw new Error("synthetic fulfill failure");
    },
    fallback: async () => { calls.fallback += 1; },
    abort: async () => { calls.aborted += 1; },
  };
  return { route: route as unknown as Route, calls };
}

test("mock POST redirect is forwarded without internal redirects or retries", async () => {
  const handle = await install();
  const { route, calls } = syntheticRoute("/api/redirect", 307, "POST");
  await handle(route);
  expect(calls.fetch).toEqual([{ maxRedirects: 0, maxRetries: 0 }]);
  expect(calls.fulfilled).toEqual([{
    status: 307,
    headers: { location: "/next", "content-type": "application/octet-stream" },
    body: Buffer.from([0, 128, 255]),
  }]);
  expect(calls.bodyReads).toBe(1);
  expect(calls.disposed).toBe(1);
});

test("mock 401 is forwarded, but a later fake refresh reports only its pathname", async () => {
  const handle = await install();
  const first = syntheticRoute("/api/missing-stub?marker=synthetic-test", 401);
  const refresh = syntheticRoute("/api/auth/refresh", 0, "POST");
  await handle(first.route);
  expect(first.calls.fulfilled.map((entry) => entry.status)).toEqual([401]);
  await expect(handle(refresh.route)).rejects.toThrow(/^(?![\s\S]*synthetic-test)[\s\S]*GET \/api\/missing-stub/);
  expect(refresh.calls.fulfilled.map((entry) => entry.status)).toEqual([599]);
  expect(refresh.calls.fetch).toHaveLength(0);
});

test("mock fulfillment failure still releases its response", async () => {
  const handle = await install();
  const { route, calls } = syntheticRoute("/api/read", 200, "GET", "fulfill");
  await expect(handle(route)).rejects.toThrow("synthetic fulfill failure");
  expect(calls.disposed).toBe(1);
});

const DISPOSE_TARGET_CLOSED = "apiResponse.dispose: Target page, context or browser has been closed";

test("context teardown during cleanup does not fail a fulfilled route", async () => {
  const handle = await install();
  const { route, calls } = syntheticRoute(
    "/api/read", 200, "GET", undefined, "Bearer fixture-token", new Error(DISPOSE_TARGET_CLOSED),
  );
  await handle(route);
  expect(calls.fulfilled.map((entry) => entry.status)).toEqual([200]);
  expect(calls.disposed).toBe(1);
});

test("context teardown during cleanup preserves the fulfillment error", async () => {
  const handle = await install();
  const { route, calls } = syntheticRoute(
    "/api/read", 200, "GET", "fulfill", "Bearer fixture-token", new Error(DISPOSE_TARGET_CLOSED),
  );
  await expect(handle(route)).rejects.toThrow("synthetic fulfill failure");
  expect(calls.disposed).toBe(1);
});

test("an unexpected response disposal error still fails the route", async () => {
  const handle = await install();
  const failure = new Error("apiResponse.dispose: synthetic unexpected failure");
  const { route, calls } = syntheticRoute("/api/read", 200, "GET", undefined, "Bearer fixture-token", failure);
  await expect(handle(route)).rejects.toThrow(failure);
  expect(calls.disposed).toBe(1);
});

test("an unreadable POST response surfaces the original error without resending", async () => {
  const handle = await install();
  const failure = new Error("synthetic body read failure");
  const { route, calls } = syntheticRoute("/api/write", 200, "POST", undefined, "Bearer fixture-token", undefined, failure);
  await expect(handle(route)).rejects.toThrow(failure);
  expect(calls.fetch).toHaveLength(1);
  expect(calls.bodyReads).toBe(1);
  expect(calls.fulfilled).toHaveLength(0);
  expect(calls.disposed).toBe(1);
  expect(calls.fallback).toBe(0);
  expect(calls.aborted).toBe(0);
});

test("an empty success body still fulfills the original status", async () => {
  const handle = await install();
  const { route, calls } = syntheticRoute("/api/write", 204, "POST");
  await handle(route);
  expect(calls.fulfilled.map(({ status, body }) => [status, body])).toEqual([[204, Buffer.alloc(0)]]);
  expect(calls.disposed).toBe(1);
});

test("mock POST network failure never resends it or falls through", async () => {
  const handle = await install();
  const { route, calls } = syntheticRoute("/api/write", 0, "POST", "fetch");
  await handle(route);
  expect(calls.fetch).toHaveLength(1);
  expect(calls.aborted).toBe(1);
  expect(calls.fallback).toBe(0);
});

test("anonymous requests fall through untouched", async () => {
  const handle = await install();
  const { route, calls } = syntheticRoute("/api/read", 0, "GET", undefined, "");
  await handle(route);
  expect(calls.fetch).toHaveLength(0);
  expect(calls.fallback).toBe(1);
});
