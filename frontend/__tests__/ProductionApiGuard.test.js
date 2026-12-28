// MEH-4467 (issue 8225): a build outside Vercel never runs on the live server.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { assertNotLocalBuildOnProduction } from "../lib/production-api-guard.cjs";

const LIVE = [
  "https://mehamakor.co.il/api",
  "https://www.mehamakor.co.il/api",
  "https://MEHAMAKOR.co.il./api",
  "https://foodmamkor-production.up.railway.app",
];

describe("a build or a local site on the production server", () => {
  it.each(LIVE)("stops outside Vercel: %s", (url) => {
    expect(() => assertNotLocalBuildOnProduction({ BACKEND_URL: url })).toThrow(/production server/);
    expect(() =>
      assertNotLocalBuildOnProduction({ BACKEND_URL: "http://localhost:8000", NEXT_PUBLIC_API_URL: url }),
    ).toThrow(/NEXT_PUBLIC_API_URL/);
  });

  it("runs on Vercel, which serves the live site", () => {
    expect(() => assertNotLocalBuildOnProduction({ VERCEL: "1", BACKEND_URL: LIVE[3] })).not.toThrow();
  });

  it.each([
    undefined,
    "http://localhost:8000",
    "http://backend:8000",
    "https://staging.mehamakor.co.il/api",
    "https://foodmamkor-staging.up.railway.app",
  ])("runs on any other server: %s", (url) => {
    expect(() => assertNotLocalBuildOnProduction({ NEXT_PUBLIC_API_URL: url })).not.toThrow();
  });

  it("next.config.js itself refuses to load, so build, start and dev all stop", () => {
    const load = (api) =>
      execFileSync(process.execPath, ["-e", 'require("./next.config.js")'], {
        cwd: path.resolve(__dirname, ".."),
        // node leaves out a variable whose value is undefined
        env: { ...process.env, VERCEL: undefined, BACKEND_URL: undefined, NEXT_PUBLIC_API_URL: api },
        stdio: "pipe",
      });
    expect(() => load(LIVE[0])).toThrow(/production server/);
    expect(() => load("http://localhost:8000")).not.toThrow();
  }, 30_000);
});
