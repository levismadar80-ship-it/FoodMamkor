/**
 * MEH-2324 — the claim token's redaction is wired into every reporter.
 *
 * claimToken.test.js proves scrubClaimTokens works; this proves each reporter
 * actually calls it. The token is a bearer credential in /claim/<token>, so a
 * dropped beforeSend line or a reverted layout swap would ship it to Sentry or
 * Vercel with every other test still green.
 * DISCRIMINATION: delete any beforeSend / beforeSendTransaction line, or render
 * the bare <SpeedInsights /> in the layout, and the matching case fails.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { render } from "@testing-library/react";

const init = vi.fn();
const addIntegration = vi.fn();
// MEH-4088: a spy, so the masks are asserted and one load can be made to fail.
const replayIntegration = vi.fn((options) => ({ name: "Replay", options }));
vi.mock("@sentry/nextjs", () => ({
  init: (...args) => init(...args),
  addIntegration: (...args) => addIntegration(...args),
  replayIntegration: (...args) => replayIntegration(...args),
  captureRouterTransitionStart: () => {},
  // sentry-browser.js imports these by name (MEH-4088), and vitest throws on a
  // named import that the mock does not define.
  captureException: () => {},
  captureMessage: () => {},
  setTag: () => {},
}));

let speedInsightsProps;
vi.mock("@vercel/speed-insights/next", () => ({
  SpeedInsights: (props) => {
    speedInsightsProps = props;
    return null;
  },
}));

const TOKEN = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJwLTEifQ.s1g-_x";
const event = () => ({
  request: { url: `https://mehamakor.co.il/claim/${TOKEN}` },
  transaction: `/claim/${TOKEN}`,
});

// Every fresh import of instrumentation-client adds a consent listener on the
// real window. Drop them after each case (in EVERY describe here) so a module
// from an earlier case cannot answer a later case's consent event.
const added = [];
const realAdd = window.addEventListener.bind(window);
beforeEach(() => {
  vi.spyOn(window, "addEventListener").mockImplementation((type, fn, opts) => {
    added.push([type, fn]);
    realAdd(type, fn, opts);
  });
});
afterEach(() => {
  for (const [type, fn] of added.splice(0)) window.removeEventListener(type, fn);
});

// Every recorder load the code started has landed and its add has run: the
// chunk import settles (vi.dynamicImportSettled), then its .then callbacks run
// before the next task. A count read after this is final, with no time budget.
const drained = async () => {
  await vi.dynamicImportSettled();
  await new Promise((resolve) => setTimeout(resolve, 0));
};

describe("Sentry configs redact the claim token", () => {
  const env = { ...process.env };
  beforeEach(() => {
    vi.resetModules();
    init.mockClear();
    process.env.SENTRY_DSN = "https://k@o.ingest.sentry.io/1";
    process.env.NEXT_PUBLIC_SENTRY_DSN = "https://k@o.ingest.sentry.io/1";
    process.env.NODE_ENV = "production";
  });
  afterEach(() => {
    process.env = { ...env };
  });

  // MEH-2536: the browser init moved to instrumentation-client.js.
  it.each([["sentry.server.config"], ["sentry.edge.config"], ["instrumentation-client"]])("%s", async (file) => {
    await import(`../${file}.js`);
    // MEH-4277: the browser SDK loads after the page (instrumentation-client.js).
    await vi.waitFor(() => expect(init).toHaveBeenCalledTimes(1));
    const options = init.mock.calls[0][0];
    for (const hook of ["beforeSend", "beforeSendTransaction"]) {
      expect(typeof options[hook], hook).toBe("function");
      expect(JSON.stringify(options[hook](event(), {})), hook).not.toContain(TOKEN);
    }
  });
});

// rrweb's own recording events carry the page URL and cannot be scrubbed
// (@sentry/replay: beforeAddRecordingEvent only sees custom events), so a tab
// that opens on a bearer-token link must record no replay at all. MEH-3193:
// a replay is also a session recording, so it waits for the "all" cookie
// answer — init carries none, and it is added only once allowed.
// DISCRIMINATION: restore the old `integrations: onClaimLink ? [] : [replay]`
// and the "no consent" rows fail (a replay at init without consent).
// MEH-4088: the replay integration is loaded with a dynamic import, so it is
// added some time after the decision. The decision is made synchronously right
// after init (lib/sentry-browser.js startSentry), so: wait for init, then for
// the expected count. A fixed wait (20 ms) went red on a loaded CI runner: the
// chunk landed late, read 0 here and was counted by the next test.

describe("Sentry client replay: consent + token links (MEH-2324, MEH-3193)", () => {
  const env = { ...process.env };
  beforeEach(() => {
    vi.resetModules();
    init.mockClear();
    addIntegration.mockClear();
    replayIntegration.mockClear();
    localStorage.clear();
    process.env.NEXT_PUBLIC_SENTRY_DSN = "https://k@o.ingest.sentry.io/1";
  });
  afterEach(() => {
    vi.restoreAllMocks();
    process.env = { ...env };
    localStorage.clear();
    window.history.replaceState({}, "", "/");
  });

  it.each([
    [`/claim/${TOKEN}`, "all", 0],
    [`/en/claim/${TOKEN}`, "all", 0],
    [`/owner-invite/${TOKEN}`, "all", 0],
    ["/claim", "all", 1],
    ["/producers", "all", 1],
    ["/producers", "essential", 0],
    ["/producers", null, 0],
  ])("opened on %s with consent %s → %s replay integration(s)", async (path, consent, count) => {
    window.history.replaceState({}, "", path);
    if (consent) localStorage.setItem("cookieConsent", consent);
    await import("../instrumentation-client.js");
    await vi.waitFor(() => expect(init).toHaveBeenCalledTimes(1));
    expect(init.mock.calls[0][0].integrations).toHaveLength(0);
    // A 0 is final once init ran: the replay is refused in the same tick.
    if (count) await vi.waitFor(() => expect(addIntegration).toHaveBeenCalledTimes(count));
    await drained();
    expect(addIntegration).toHaveBeenCalledTimes(count);
  });

  // The consent listener is attached when the SDK starts (after init), and a
  // refusal is made in the same tick as the event; only an accepted replay
  // waits for its chunk.
  const started = () => vi.waitFor(() => expect(init).toHaveBeenCalledTimes(1));

  it("is added the moment she accepts all cookies, once", async () => {
    window.history.replaceState({}, "", "/producers");
    await import("../instrumentation-client.js");
    await started();
    expect(addIntegration).not.toHaveBeenCalled();
    const { setCookieConsent } = await import("../lib/cookie-consent.js");
    setCookieConsent("all");
    await vi.waitFor(() => expect(addIntegration).toHaveBeenCalledTimes(1));
    setCookieConsent("all");
    await drained();
    expect(replayIntegration).toHaveBeenCalledTimes(1);
    expect(addIntegration).toHaveBeenCalledTimes(1);
  });

  it("two consent events while the recorder is still loading add it once", async () => {
    window.history.replaceState({}, "", "/producers");
    await import("../instrumentation-client.js");
    await started();
    const { setCookieConsent } = await import("../lib/cookie-consent.js");
    setCookieConsent("all");
    setCookieConsent("all");
    await vi.waitFor(() => expect(addIntegration).toHaveBeenCalledTimes(1));
    await drained();
    expect(replayIntegration).toHaveBeenCalledTimes(1);
    expect(addIntegration).toHaveBeenCalledTimes(1);
  });

  it("the replay keeps every mask on (text, inputs, media)", async () => {
    window.history.replaceState({}, "", "/producers");
    localStorage.setItem("cookieConsent", "all");
    await import("../instrumentation-client.js");
    await vi.waitFor(() => expect(addIntegration).toHaveBeenCalledTimes(1));
    expect(addIntegration.mock.calls[0][0].options).toEqual({
      maskAllText: true,
      maskAllInputs: true,
      blockAllMedia: true,
    });
  });

  it("a recorder that fails to load adds nothing, and the next consent event retries", async () => {
    replayIntegration.mockImplementationOnce(() => {
      throw new Error("chunk load failed");
    });
    window.history.replaceState({}, "", "/producers");
    localStorage.setItem("cookieConsent", "all");
    await import("../instrumentation-client.js");
    await vi.waitFor(() => expect(replayIntegration).toHaveBeenCalledTimes(1));
    expect(addIntegration).not.toHaveBeenCalled();
    const { setCookieConsent } = await import("../lib/cookie-consent.js");
    // The retry is armed once the failed load settles; until then an event is
    // refused as "already loading", so send one each poll.
    await vi.waitFor(() => {
      setCookieConsent("all");
      expect(addIntegration).toHaveBeenCalledTimes(1);
    });
    expect(replayIntegration).toHaveBeenCalledTimes(2);
  });

  it("accepting all cookies on a token link still records nothing", async () => {
    window.history.replaceState({}, "", `/owner-invite/${TOKEN}`);
    await import("../instrumentation-client.js");
    await started();
    const { setCookieConsent } = await import("../lib/cookie-consent.js");
    setCookieConsent("all");
    expect(replayIntegration).not.toHaveBeenCalled();
    expect(addIntegration).not.toHaveBeenCalled();
  });
});

describe("Speed Insights redacts the claim token", () => {
  it("SpeedInsightsRedacted passes a redacting beforeSend", async () => {
    const { default: SpeedInsightsRedacted } = await import("@/components/SpeedInsightsRedacted");
    render(<SpeedInsightsRedacted />);
    const out = speedInsightsProps.beforeSend({ type: "vital", url: `https://mehamakor.co.il/claim/${TOKEN}` });
    expect(out.url).toBe("https://mehamakor.co.il/claim/[token]");
  });

  // The layout is an async server component, so this one reads its source:
  // it must render the redacting wrapper and never the bare reporter.
  it("the locale layout renders the wrapper, not the bare component", () => {
    const layout = readFileSync(path.join(path.resolve(__dirname, ".."), "app/[locale]/layout.js"), "utf8");
    expect(layout).toMatch(/<SpeedInsightsRedacted\s*\/>/);
    expect(layout).not.toMatch(/<SpeedInsights[\s/>]/);
    expect(layout).not.toMatch(/from "@vercel\/speed-insights\/next"/);
  });
});
