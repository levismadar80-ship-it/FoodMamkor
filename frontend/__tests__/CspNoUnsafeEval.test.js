/**
 * MEH-4280 (MEH-3304 stage 2): the CSP a production build sends has no
 * 'unsafe-eval', and the stage-1 Report-Only twin is gone. `next dev` keeps
 * eval, which React's development build needs. next.config.js cannot be
 * require()d under the jsdom suite (see PosthogCsp.test.js), so the REAL
 * headers() output is read from a child Node process with placeholder public env.
 */
import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";

const SCRIPT = `const c = require("./next.config.js"); c.headers().then((r) => {
  const h = r.find((x) => x.source === "/(.*)").headers;
  process.stdout.write("@@" + JSON.stringify({ ...Object.fromEntries(h.map((x) => [x.key, x.value])), poweredByHeader: c.poweredByHeader }));
});`;

const readHeaders = ({ dsn, nodeEnv }) => {
  const out = execFileSync(process.execPath, ["-e", SCRIPT], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: nodeEnv,
      NEXT_PUBLIC_API_URL: "https://example.test/api",
      NEXT_PUBLIC_SENTRY_DSN: dsn,
      VERCEL_ENV: "",
    },
    timeout: 60000,
    stdio: ["ignore", "pipe", "ignore"],
  }).toString();
  return JSON.parse(out.slice(out.indexOf("@@") + 2));
};
const DSN = "https://k@o1.ingest.sentry.io/123";
const prod = readHeaders({ dsn: DSN, nodeEnv: "production" });

const scriptSrc = (headers) =>
  headers["Content-Security-Policy"]
    .split(";")
    .map((d) => d.trim().split(/\s+/))
    .find(([k]) => k === "script-src")
    .slice(1);

describe("CSP without 'unsafe-eval' (MEH-4280)", () => {
  it("a production build sends script-src without 'unsafe-eval'", () => {
    const src = scriptSrc(prod);
    expect(src, "control: the enforced script-src was found").toContain("'self'");
    expect(src).not.toContain("'unsafe-eval'");
  });

  it("the Report-Only twin of stage 1 is gone, and reports still go to Sentry", () => {
    expect(prod["Content-Security-Policy-Report-Only"]).toBeUndefined();
    expect(prod["Content-Security-Policy"]).toMatch(/report-uri https:\/\/[^;]*ingest\.sentry\.io/);
  });

  it("next dev keeps 'unsafe-eval', which React's development build needs", () => {
    expect(scriptSrc(readHeaders({ dsn: DSN, nodeEnv: "development" }))).toContain("'unsafe-eval'");
  });

  // MEH-3286: no DSN → no report-uri, and still no Report-Only header.
  it("without a Sentry DSN the CSP is still sent, with no report-uri", () => {
    const bare = readHeaders({ dsn: "", nodeEnv: "production" });
    expect(bare["Content-Security-Policy"], "control: the enforced CSP is still sent").toContain("default-src 'self'");
    expect(bare["Content-Security-Policy"]).not.toContain("report-uri");
    expect(bare["Content-Security-Policy-Report-Only"]).toBeUndefined();
  });
});

// MEH-4775: both came out of the ZAP scan of staging (22/12/2026, MEH-4213).
describe("response header hardening (MEH-4775)", () => {
  it("no page may be framed: frame-ancestors 'none' in the CSP, next to X-Frame-Options", () => {
    const directives = prod["Content-Security-Policy"].split(";").map((d) => d.trim());
    expect(directives).toContain("frame-ancestors 'none'");
    expect(prod["X-Frame-Options"]).toBe("DENY");
  });

  it("Next does not announce itself in X-Powered-By (its default is to send it)", () => {
    expect(prod.poweredByHeader).toBe(false);
  });
});
