/**
 * Module:   InstrumentationRequestError.test
 * Purpose:  A page that throws on the server reaches Sentry, without the
 *           visitor's cookies (MEH-4467; region pages failed unseen 25/12/2026).
 * Related:  instrumentation.js
 */
import { describe, expect, it, vi } from "vitest";

const captureRequestError = vi.hoisted(() => vi.fn());
vi.mock("@sentry/nextjs", () => ({ captureRequestError }));

import * as instrumentation from "../instrumentation";

const context = { routerKind: "App Router", routePath: "/[locale]/producers/region/[region]", routeType: "render" };

describe("onRequestError", () => {
  it("reports the error and its page, and no header but the user agent", async () => {
    const error = new Error("landing listing failed: 429");
    const request = {
      path: "/producers/region/south",
      method: "GET",
      headers: { cookie: "session=secret", authorization: "Bearer secret", "user-agent": "UA" },
    };
    await instrumentation.onRequestError(error, request, context);
    expect(captureRequestError).toHaveBeenCalledExactlyOnceWith(
      error,
      { path: "/producers/region/south", method: "GET", headers: { "user-agent": "UA" } },
      context,
    );
  });
});
