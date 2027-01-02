import { describe, it, expect } from "vitest";
import { readdirSync } from "node:fs";
import path from "node:path";
import { replayAllowed } from "@/lib/sentry-replay-gate";
import { redactClaimPath } from "@/lib/claim-token";

/** No session recorder on a page whose address holds a secret (MEH-4467). */

const APP = path.join(__dirname, "..", "app", "[locale]");

// Every route folder with a [token] segment, read from the tree so a new one
// cannot be forgotten.
function tokenRoutes(dir = APP, prefix = "") {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (!entry.isDirectory()) return [];
    if (entry.name === "[token]") return [`${prefix}/abc123def456`];
    const segment = entry.name.startsWith("(") ? "" : `/${entry.name}`;
    return tokenRoutes(path.join(dir, entry.name), prefix + segment);
  });
}

// Links the server mails or hands out with the secret in the query or hash.
const OTHER_SECRET_LINKS = [
  "/reset-password?token=abc",
  "/verify-email?token=abc",
  "/newsletter/confirm?token=abc",
  "/newsletter/unsubscribe?token=abc",
  "/unsubscribe/weekly?token=abc",
  "/unsubscribe/owner?lang=he&token=abc",
  "/delivery-waitlist/host-confirm?token=abc",
  "/freshness/confirm?token=abc",
  "/order-destinations/verify?token=abc",
  "/order/5#t=abc",
  "/p/some-farm?rt=abc",
  "/register/producer?prefill=abc",
  "/order/handover#t=abc",
  "/events/5#t=abcdefghijklmnopqrst",
  "/en/experiences/5#t=abcdefghijklmnopqrst",
  "/login?redirect=%2Fdraft-preview%2Fabc123def456",
  "/login?redirect=%2Freset-password%3Ftoken%3Dabc",
];

describe("session recording on secret links", () => {
  const routes = tokenRoutes();

  it("finds the token routes", () => {
    expect(routes.length).toBeGreaterThanOrEqual(7);
  });

  it.each([...routes, ...routes.map((r) => `/en${r}`), ...OTHER_SECRET_LINKS])("is off on %s", (address) => {
    expect(replayAllowed(address, true)).toBe(false);
  });

  it.each(["/", "/producers?city=x", "/reset-password", "/unsubscribe/weekly", "/producer/dashboard/orders/day"])(
    "stays on for %s",
    (address) => {
      expect(replayAllowed(address, true)).toBe(true);
    },
  );
});

describe("telemetry redaction of the same query links", () => {
  it.each(["/p/some-farm?rt=abc123", "/register/producer?prefill=abc123"])("redacts %s", (address) => {
    expect(redactClaimPath(address)).not.toContain("abc123");
  });
});
