// Forward a real backend answer from a route handler.
//
// `route.fulfill({ response })` with no body makes fulfill read the body
// later from the fetched response; if that response was disposed by then,
// fulfill throws «Fetch response has been disposed» and the test fails
// (home-03 «category tiles», PR #6619 run 49627597140, passed on retry). So
// the body is read at once and passed as bytes. The headers lose the ones
// that describe the wire form (the body here is already decoded), so a
// gzip answer is not served as gzip again.
import type { APIResponse, Route } from "@playwright/test";

const WIRE = new Set(["content-encoding", "content-length", "transfer-encoding"]);

/**
 * Fulfill with the fetched status, headers and decoded body. Legacy fallback
 * callers get null for an unreadable body; strict callers cannot resend it.
 */
export async function forwardReal(
  route: Route,
  real: APIResponse | null,
  { bodyReadFailure = "return-null" }: { bodyReadFailure?: "throw" | "return-null" } = {},
): Promise<true | null> {
  if (!real) return null;
  const body = bodyReadFailure === "throw" ? await real.body() : await real.body().catch(() => null);
  if (!body) return null;
  const headers = Object.fromEntries(Object.entries(real.headers()).filter(([k]) => !WIRE.has(k.toLowerCase())));
  await route.fulfill({ status: real.status(), headers, body });
  return true;
}
