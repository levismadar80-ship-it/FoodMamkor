/**
 * Module:   PlaywrightChromiumSwitch
 * Purpose:  Every Chromium project starts its browser with
 *           --disable-best-effort-tasks, and no WebKit project does (MEH-4854).
 *           Without it a page can wait for its own frame for good (1 of 540
 *           editor tests in a CI run on 28/12).
 * Does NOT: run a browser: it reads the exported config object (testing.md: a
 *           config shape is read). It does not check the scripts that launch
 *           Chromium themselves and set the switch in their own call.
 * History:  MEH-4854 (creation).
 */
import { describe, it, expect, vi, afterEach } from "vitest";

const SWITCH = "--disable-best-effort-tasks";

async function projects() {
  vi.resetModules();
  vi.stubEnv("PW_WEBKIT", "1");
  // The golden project exists only when the command line asks for it.
  vi.spyOn(process, "argv", "get").mockReturnValue(["node", "playwright", "--project=golden"]);
  const { default: config } = await import("../playwright.config");
  // What a project does not set itself comes from the shared `use`.
  const shared = config.use.launchOptions;
  return config.projects.map((p) => ({
    name: p.name,
    webkit: p.use.browserName === "webkit",
    on: ((p.use.launchOptions ?? shared)?.args ?? []).includes(SWITCH),
  }));
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Chromium's background tile jobs in E2E (MEH-4854)", () => {
  it("are off in every Chromium project", async () => {
    const chromium = (await projects()).filter((p) => !p.webkit);
    expect(chromium.map((p) => p.name)).toEqual(expect.arrayContaining(["desktop", "mobile", "golden"]));
    expect(chromium.filter((p) => !p.on)).toEqual([]);
  });

  it("the switch never reaches WebKit, which does not know it", async () => {
    const webkit = (await projects()).filter((p) => p.webkit);
    expect(webkit).not.toEqual([]);
    expect(webkit.filter((p) => p.on)).toEqual([]);
  });
});
