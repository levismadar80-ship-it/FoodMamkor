// MEH-4634 self-test for e2e/flows/_feed-get.ts against the real helper, with a
// fake request so no backend and no wall clock are involved.
import { test, expect } from "@playwright/test";
import type { APIResponse } from "@playwright/test";
import { getFeed, retryAfterSeconds, MAX_TRIES, MAX_WAIT_S } from "./_feed-get";

function fake(statuses: number[], headers: Record<string, string> = {}) {
  const calls: string[] = [];
  const request = {
    get: async (path: string) => {
      calls.push(path);
      const status = statuses[Math.min(calls.length - 1, statuses.length - 1)];
      return { status: () => status, ok: () => status < 400, headers: () => headers } as unknown as APIResponse;
    },
  };
  return { request: request as never, calls };
}

test.describe("MEH-4634 getFeed waits out a 429 and nothing else", () => {
  test.beforeEach(({ browserName: _ }, info) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the project name, which the product cannot move
    test.skip(info.project.name !== "desktop", "pure logic; one project is enough");
  });

  test("429, 429, 200 returns the 200 after two waits of Retry-After", async () => {
    const { request, calls } = fake([429, 429, 200], { "retry-after": "7" });
    const waits: number[] = [];
    const before = test.info().timeout;
    const res = await getFeed(request, "/api/producers", async (ms) => void waits.push(ms));
    expect(res.status()).toBe(200);
    // Each wait is added to the running test's budget, so it cannot time out mid-wait.
    expect(test.info().timeout - before).toBe(2 * (7 + 10) * 1000);
    expect(calls).toHaveLength(3);
    expect(waits).toEqual([7000, 7000]);
  });

  test("a 500 comes back on the first try, with no wait", async () => {
    const { request, calls } = fake([500, 200]);
    const waits: number[] = [];
    const res = await getFeed(request, "/api/producers", async (ms) => void waits.push(ms));
    expect(res.status()).toBe(500);
    expect(calls).toHaveLength(1);
    expect(waits).toEqual([]);
  });

  test("a 429 that never clears stops after MAX_TRIES and returns the 429", async () => {
    const { request, calls } = fake([429]);
    const res = await getFeed(request, "/api/producers", async () => {});
    expect(res.status()).toBe(429);
    expect(calls).toHaveLength(MAX_TRIES);
  });

  test("Retry-After: missing means one window, a huge value is capped", () => {
    const h = (v?: string) => ({ headers: (): Record<string, string> => (v === undefined ? {} : { "retry-after": v }) });
    expect(retryAfterSeconds(h())).toBe(60);
    expect(retryAfterSeconds(h("3"))).toBe(3);
    expect(retryAfterSeconds(h("3600"))).toBe(MAX_WAIT_S);
  });
});
