import { expect, test, type BrowserContext, type Route } from "@playwright/test";
import { blockUnstubbedWrites } from "./_real-session";

const ORIGIN = "https://fixture.invalid";
const SEEN = "/api/producers/me/product-orders/seen";
const LOCALE = "/api/users/me/locale";

/** The guard's route handler, run on one made-up request. */
async function answer(method: string, path: string) {
  let handle: ((route: Route) => Promise<void>) | undefined;
  await blockUnstubbedWrites({
    route: async (_match: unknown, h: typeof handle) => { handle = h; },
  } as unknown as BrowserContext);
  const got = { fallbacks: 0, fulfilled: [] as { status?: number; json?: unknown }[], error: "" };
  const route = {
    request: () => ({ url: () => ORIGIN + path, method: () => method }),
    fallback: async () => { got.fallbacks += 1; },
    fulfill: async (options: { status?: number; json?: unknown }) => { got.fulfilled.push(options); },
  };
  await handle?.(route as unknown as Route).catch((e: Error) => { got.error = e.message; });
  return got;
}

test("the board's own «seen» report is answered here: no failure, nothing sent on (MEH-4888)", async () => {
  expect(await answer("POST", SEEN)).toEqual({ fallbacks: 0, fulfilled: [{ json: { seen: 0 } }], error: "" });
});

test("the site's language, sent when a page opens, is answered here too (MEH-4467)", async () => {
  expect(await answer("PUT", `${LOCALE}?locale=en`)).toEqual({ fallbacks: 0, fulfilled: [{ status: 204 }], error: "" });
});

test("any other write on the orders board still fails the test and is not sent on", async () => {
  for (const [method, path] of [
    ["POST", "/api/producers/me/product-orders/bulk"],
    ["POST", `${SEEN}/extra`],
    ["DELETE", SEEN],
    ["POST", LOCALE],
    ["PUT", "/api/users/me"],
    ["POST", "/api/auth/logout"],
  ]) {
    const got = await answer(method, path);
    expect(got.error, `${method} ${path}`).toContain("Unstubbed write");
    expect(got.fulfilled.map((f) => f.status)).toEqual([599]);
    expect(got.fallbacks).toBe(0);
  }
});

test("reads and the session refresh go on as before", async () => {
  for (const [method, path] of [["GET", SEEN], ["POST", "/api/auth/refresh"]]) {
    expect(await answer(method, path)).toEqual({ fallbacks: 1, fulfilled: [], error: "" });
  }
});
