/**
 * Module:   PlaywrightChromiumSwitch
 * Purpose:  Every Chromium project starts its browser with
 *           --disable-best-effort-tasks, and no WebKit project does (MEH-4854).
 *           Without it a page can wait for its own frame for good, about once
 *           in 540 editor tests on CI.
 * Does NOT: run a browser. It reads the exported config object, the one place
 *           the switch is set (testing.md: a config shape is read).
 * History:  MEH-4854 (creation).
 */
import { describe, it, expect, vi, afterEach } from "vitest";

const SWITCH = "--disable-best-effort-tasks";

async function projects() {
  vi.resetModules();
  vi.stubEnv("PW_WEBKIT", "1");
  const { default: config } = await import("../playwright.config");
  return config.projects.map((p) => ({
    name: p.name,
    webkit: p.use.browserName === "webkit",
    on: (p.use.launchOptions?.args ?? []).includes(SWITCH),
  }));
}

afterEach(() => vi.unstubAllEnvs());

describe("Chromium's background tile jobs in E2E (MEH-4854)", () => {
  it("are off in every Chromium project", async () => {
    const chromium = (await projects()).filter((p) => !p.webkit);
    expect(chromium.map((p) => p.name)).toEqual(expect.arrayContaining(["desktop", "mobile"]));
    expect(chromium.filter((p) => !p.on)).toEqual([]);
  });

  it("the switch never reaches WebKit, which does not know it", async () => {
    const webkit = (await projects()).filter((p) => p.webkit);
    expect(webkit).not.toEqual([]);
    expect(webkit.filter((p) => p.on)).toEqual([]);
  });
});
