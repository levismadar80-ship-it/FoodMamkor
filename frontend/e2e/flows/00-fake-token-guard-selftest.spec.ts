import { EventEmitter } from "node:events";
import { expect, test, type BrowserContext, type Response, type Route } from "@playwright/test";
import { guardFakeToken401 } from "./_unstubbed-me-guard";

const ORIGIN = "https://fixture.invalid";
const FAKE = "Bearer fixture-token";
const JWT = "Bearer fixture.header.signature";

async function install() {
  type RouteEntry = { match: RegExp; handle: (route: Route) => Promise<void> };
  const routes: RouteEntry[] = [];
  const events = new EventEmitter();
  const context = Object.assign(events, {
    route: async (match: RouteEntry["match"], handle: RouteEntry["handle"]) => {
      routes.push({ match, handle });
    },
  });
  await guardFakeToken401(context as unknown as BrowserContext, ORIGIN, "synthetic.spec.ts");
  return { routes, events };
}

function request(url: string, method: string, auth = FAKE) {
  return { url: () => new URL(url, ORIGIN).href, method: () => method, headers: () => ({ authorization: auth }) };
}

function emitResponse(events: EventEmitter, path: string, status = 401, auth = FAKE) {
  events.emit("response", {
    status: () => status,
    request: () => request(path, "GET", auth),
    body: () => { throw new Error("observer must never read a response body"); },
  } as unknown as Response);
}

function syntheticRoute(method = "POST", auth = FAKE, fulfillError?: Error) {
  const responded: Array<{ status: number; body: string }> = [];
  let fallbacks = 0;
  const route = {
    request: () => request("/api/auth/refresh", method, auth),
    fetch: () => { throw new Error("guard must never re-send requests"); },
    fulfill: async (options: typeof responded[number]) => {
      if (fulfillError) throw fulfillError;
      responded.push(options);
    },
    fallback: async () => { fallbacks += 1; },
  };
  return { route: route as unknown as Route, responded, fallbacks: () => fallbacks };
}

test("only the fixture-origin refresh path is routed; native redirects and API calls are untouched", async () => {
  const { routes } = await install();
  expect(routes).toHaveLength(1);
  expect(routes[0].match).toBeInstanceOf(RegExp);
  expect(routes[0].match.test(new URL("/api/auth/refresh", ORIGIN).href)).toBe(true);
  expect(routes[0].match.test(new URL("/api/auth/refresh?hint=fixture", ORIGIN).href)).toBe(true);
  for (const path of ["/api/read", "/api/redirect", "/api/producers/me", "/other/api/auth/refresh", "/api/auth/refresh/extra",
    "https://other.invalid/api/auth/refresh", "https://fixtureXinvalid/api/auth/refresh"]) {
    expect(routes[0].match.test(new URL(path, ORIGIN).href)).toBe(false);
  }
});

test("observe fake API rejection without touching its body and report it without queries", async () => {
  const { routes, events } = await install();
  emitResponse(events, "/api/found?marker=synthetic-private", 401);
  emitResponse(events, "/api/ordinary", 403);
  emitResponse(events, "/api/jwt", 401, JWT);
  emitResponse(events, "https://other.invalid/api/external", 401);
  const refresh = syntheticRoute();
  await expect(routes[0].handle(refresh.route)).rejects.toThrow(/GET \/api\/found/);
  expect(refresh.responded.map((value) => value.status)).toEqual([599]);
  expect(refresh.responded[0].body).not.toMatch(/synthetic-private|ordinary|jwt|external/);
  expect(refresh.fallbacks()).toBe(0);
});

test("refresh still fails before the asynchronous browser can report a cause", async () => {
  const { routes } = await install();
  const refresh = syntheticRoute();
  await expect(routes[0].handle(refresh.route)).rejects.toThrow(/none recorded/);
  expect(refresh.responded.map((value) => value.status)).toEqual([599]);
});

test("JWT, anonymous and non-POST refreshes pass through unchanged", async () => {
  const { routes } = await install();
  for (const refresh of [syntheticRoute("POST", JWT), syntheticRoute("POST", ""), syntheticRoute("GET")]) {
    await routes[0].handle(refresh.route);
    expect(refresh.fallbacks()).toBe(1);
    expect(refresh.responded).toHaveLength(0);
  }
});

test("unknown refresh fulfillment errors still surface", async () => {
  const { routes } = await install();
  const failure = new Error("synthetic fulfillment failure");
  await expect(routes[0].handle(syntheticRoute("POST", FAKE, failure).route)).rejects.toThrow(failure);
});

test("recent diagnostic paths are bounded, de-duplicated, and context-local", async () => {
  const { routes, events } = await install();
  for (let i = 0; i < 23; i += 1) emitResponse(events, `/api/rejected-${i}`);
  emitResponse(events, "/api/rejected-22");
  const refresh = syntheticRoute();
  await expect(routes[0].handle(refresh.route)).rejects.toThrow(/GET \/api\/rejected-22/);
  const body = refresh.responded[0].body;
  expect(body.match(/GET \/api\/rejected-/g)).toHaveLength(20);
  expect(body).not.toMatch(/rejected-0\b/);
  const other = await install();
  await expect(other.routes[0].handle(syntheticRoute().route)).rejects.toThrow(/none recorded/);
});

test("closing the shared context detaches its passive observer", async () => {
  const { events } = await install();
  expect(events.listenerCount("response")).toBe(1);
  events.emit("close");
  expect(events.listenerCount("response")).toBe(0);
});
