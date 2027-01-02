/**
 * MEH-4467 — several open tabs renew the sign-in one at a time (lib/api.js
 * renewToken, lib/one-tab.js). On 31/12 five business pages open in the admin
 * renewed together and signed each other out: /auth/refresh answers with a
 * token and with the cookie it is checked against, and one tab's token met the
 * other tab's cookie. Here each "tab" is its own copy of lib/api.js over one
 * localStorage, one cookie and one lock, as in a browser.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));

const ON_THE_WAY_MS = 10;
/** From the cookie being stored to the page's code seeing the answer. */
const TO_THE_PAGE_MS = 5;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let cookie;
let renewals;
let expired;
const onExpired = () => (expired += 1);

/** The server: a token is good only beside the cookie that came with it. */
async function server(config) {
  const answer = (status, data) => {
    const response = { status, data, headers: {}, config };
    if (status === 200) return response;
    throw Object.assign(new Error(String(status)), { config, response });
  };
  if (config.url === "/auth/refresh") {
    renewals += 1;
    const mine = `t${renewals}`;
    await wait(ON_THE_WAY_MS);
    cookie = mine;
    await wait(TO_THE_PAGE_MS);
    return answer(200, { access_token: mine });
  }
  const good = config.headers.Authorization === `Bearer ${cookie}`;
  await wait(1);
  return good ? answer(200, { ok: true }) : answer(401, { detail: "אסימון לא תקין" });
}

async function openTab() {
  vi.resetModules();
  const { default: api } = await import("../lib/api.js");
  api.defaults.adapter = server;
  return api;
}

/** One lock for all tabs, granted in turn, as navigator.locks grants it. */
function browserLocks() {
  let last = Promise.resolve();
  return {
    request: (_name, { signal }, run) => {
      const turn = last.then(() => {
        if (signal.aborted) throw new DOMException("aborted", "AbortError");
        return run();
      });
      last = turn.catch(() => {});
      return Promise.race([
        turn,
        new Promise((_, reject) => {
          signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        }),
      ]);
    },
  };
}

beforeEach(() => {
  cookie = "gone";
  renewals = 0;
  expired = 0;
  localStorage.setItem("token", "old");
  window.addEventListener("auth:expired", onExpired);
  Object.defineProperty(navigator, "locks", { value: browserLocks(), configurable: true });
});

afterEach(() => {
  window.removeEventListener("auth:expired", onExpired);
  delete navigator.locks;
  localStorage.clear();
});

describe("several tabs whose sign-in ran out at the same moment", () => {
  it("one renews, the others use its token, and nobody is signed out", async () => {
    const tabs = [await openTab(), await openTab(), await openTab()];

    const answers = await Promise.allSettled(
      tabs.map(async (tab, i) => {
        await wait(i * 2);
        return (await tab.get("/admin/dashboard")).data;
      }),
    );

    expect(answers.map((a) => a.value)).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(renewals).toBe(1);
    expect(expired).toBe(0);
    expect(localStorage.getItem("token")).toBe("t1");
  });

  it("a tab that waits too long for its turn fails like a timeout and stays signed in", async () => {
    const tab = await openTab();
    tab.defaults.timeout = 20;
    navigator.locks.request("auth-refresh", { signal: new AbortController().signal }, () => new Promise(() => {}));

    await expect(tab.get("/admin/dashboard")).rejects.toMatchObject({ code: "ECONNABORTED" });

    expect(renewals).toBe(0);
    expect(expired).toBe(0);
    expect(localStorage.getItem("token")).toBe("old");
  });
});
