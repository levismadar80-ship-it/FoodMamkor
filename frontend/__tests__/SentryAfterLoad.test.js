/**
 * MEH-4277 — the browser Sentry SDK loads after the page, not in its first
 * load, and nothing the page throws in between is lost. Replaces the
 * source-text checks of SentryClientInitFile.test.js (MEH-2536) with
 * behaviour: import instrumentation-client.js as Next does, then watch when
 * Sentry.init runs and what it reports.
 * DISCRIMINATION: put `import * as Sentry from "@sentry/nextjs"` and a direct
 * Sentry.init back at the top of instrumentation-client.js and the "before
 * load" case fails; drop the early-error queue and the "thrown before" case fails.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { existsSync } from "node:fs";
import path from "node:path";

const init = vi.fn();
const captureException = vi.fn();
const routerStart = vi.fn();
const captureMessage = vi.fn();
const setTag = vi.fn();
vi.mock("@sentry/nextjs", () => ({
  init: (...args) => init(...args),
  captureException: (...args) => captureException(...args),
  captureMessage: (...args) => captureMessage(...args),
  setTag: (...args) => setTag(...args),
  addIntegration: () => {},
  replayIntegration: () => ({}),
  captureRouterTransitionStart: (...args) => routerStart(...args),
}));

// MEH-2109: the router hook also starts the top progress bar.
const navStarted = vi.fn();
vi.mock("../lib/nav-progress", () => ({ navigationStarted: (...args) => navStarted(...args) }));

const setReadyState = (value) =>
  Object.defineProperty(document, "readyState", { value, configurable: true });

// Each import adds window listeners; drop them so cases stay independent.
const added = [];
const realAdd = window.addEventListener.bind(window);

describe("browser Sentry after load (MEH-4277)", () => {
  const env = { ...process.env };
  beforeEach(() => {
    vi.resetModules();
    init.mockClear();
    captureException.mockClear();
    captureMessage.mockClear();
    setTag.mockClear();
    routerStart.mockClear();
    navStarted.mockClear();
    process.env.NEXT_PUBLIC_SENTRY_DSN = "https://k@o.ingest.sentry.io/1";
    vi.spyOn(window, "addEventListener").mockImplementation((type, fn, opts) => {
      added.push([type, fn]);
      realAdd(type, fn, opts);
    });
  });
  afterEach(() => {
    for (const [type, fn] of added.splice(0)) window.removeEventListener(type, fn);
    vi.restoreAllMocks();
    process.env = { ...env };
    delete document.readyState; // back to jsdom's own getter
  });

  it("does not start Sentry while the page is loading, and starts it after load", async () => {
    setReadyState("loading");
    await import("../instrumentation-client.js");
    // Long enough for the lazy chunk if anything had started it.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(init).not.toHaveBeenCalled();
    window.dispatchEvent(new Event("load"));
    await vi.waitFor(() => expect(init).toHaveBeenCalledTimes(1));
    expect(init.mock.calls[0][0].dsn).toBe("https://k@o.ingest.sentry.io/1");
  });

  it("an error thrown before load starts Sentry at once and is reported", async () => {
    setReadyState("loading");
    await import("../instrumentation-client.js");
    const boom = new Error("before the SDK");
    window.dispatchEvent(new ErrorEvent("error", { error: boom, message: boom.message }));
    await vi.waitFor(() => expect(init).toHaveBeenCalledTimes(1));
    expect(captureException).toHaveBeenCalledWith(boom, expect.anything());
  });

  it("a rejection before load is reported too", async () => {
    setReadyState("loading");
    await import("../instrumentation-client.js");
    const reason = new Error("rejected early");
    const e = new Event("unhandledrejection");
    e.reason = reason;
    window.dispatchEvent(e);
    await vi.waitFor(() => expect(captureException).toHaveBeenCalled());
    expect(captureException).toHaveBeenCalledWith(reason, expect.anything());
  });

  it("the router hook does nothing before the SDK and forwards after it", async () => {
    setReadyState("loading");
    const mod = await import("../instrumentation-client.js");
    mod.onRouterTransitionStart("/a", "push");
    expect(routerStart).not.toHaveBeenCalled();
    window.dispatchEvent(new Event("load"));
    await vi.waitFor(() => expect(init).toHaveBeenCalled());
    mod.onRouterTransitionStart("/b", "push");
    expect(routerStart).toHaveBeenCalledWith("/b", "push");
  });

  it("the router hook starts the progress bar before the SDK, and without a DSN", async () => {
    setReadyState("loading");
    const withDsn = await import("../instrumentation-client.js");
    withDsn.onRouterTransitionStart("/he/events", "push");
    expect(navStarted).toHaveBeenCalledWith("/he/events", "push");
    expect(routerStart).not.toHaveBeenCalled();
    vi.resetModules();
    navStarted.mockClear();
    process.env.NEXT_PUBLIC_SENTRY_DSN = "";
    const noDsn = await import("../instrumentation-client.js");
    noDsn.onRouterTransitionStart("/he/map", "replace");
    expect(navStarted).toHaveBeenCalledWith("/he/map", "replace");
  });

  it("without a DSN nothing starts, even after load", async () => {
    process.env.NEXT_PUBLIC_SENTRY_DSN = "";
    setReadyState("loading");
    await import("../instrumentation-client.js");
    window.dispatchEvent(new Event("load"));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(init).not.toHaveBeenCalled();
  });

  it("the init keeps the house options: environment, sampling, replay rate, test-traffic guard", async () => {
    const { clientTracesSampleRate } = await import("../lib/sentry-sampling");
    const { clientSentryEnvironment } = await import("../lib/sentry-environment");
    const { startSentry } = await import("../lib/sentry-browser");
    startSentry({ dsn: "https://k@o.ingest.sentry.io/1", openedOn: "/" });
    const o = init.mock.calls[0][0];
    expect(o.environment).toBe(clientSentryEnvironment(window.location.hostname));
    expect(o.tracesSampleRate).toBe(clientTracesSampleRate(window.location.hostname));
    expect(o.replaysOnErrorSampleRate).toBe(0.25); // MEH-3382
    expect(o.replaysSessionSampleRate).toBe(0);
    // MEH-2324: under the v11 default ("stream") beforeSendTransaction never
    // runs, so the claim-token scrub and the test-traffic guard below would be dead.
    expect(o.traceLifecycle).toBe("static");
    // Our own E2E runs (navigator.webdriver) are dropped, errors and transactions.
    expect(o.beforeSend({ message: "x" }), "control: a real visitor's event is sent").not.toBeNull();
    Object.defineProperty(navigator, "webdriver", { value: true, configurable: true });
    expect(o.beforeSend({ message: "x" })).toBeNull();
    expect(o.beforeSendTransaction({ transaction: "/x" })).toBeNull();
    delete navigator.webdriver;
  });

  // Reviewer finding: an error boundary's captureException ran before the SDK
  // had loaded and was dropped. Through lib/sentry-capture.js it is queued,
  // loads the SDK at once, and arrives — in order, with the other calls.
  it("a report made through sentry-capture before load starts Sentry and arrives", async () => {
    setReadyState("loading");
    await import("../instrumentation-client.js");
    const capture = await import("../lib/sentry-capture.js");
    const boom = new Error("boundary");
    capture.setTag("launch_cohort", "m1");
    capture.captureException(boom);
    capture.captureMessage("schema drift", { level: "warning" });
    await vi.waitFor(() => expect(init).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(captureException).toHaveBeenCalledWith(boom));
    expect(setTag).toHaveBeenCalledWith("launch_cohort", "m1");
    expect(captureMessage).toHaveBeenCalledWith("schema drift", { level: "warning" });
    expect(setTag.mock.invocationCallOrder[0]).toBeLessThan(captureException.mock.invocationCallOrder[0]);
    // After the hand-off a call goes straight through.
    capture.captureMessage("later");
    expect(captureMessage).toHaveBeenLastCalledWith("later");
  });

  // MEH-4088: useLaunchCohortTag sets a tag on every page mount; that alone
  // loaded the SDK during hydration, before the load event (measured on
  // production 08/12). A tag waits for the SDK; it does not start it.
  it("a tag set before load does not start Sentry, and is applied once it starts", async () => {
    setReadyState("loading");
    await import("../instrumentation-client.js");
    const capture = await import("../lib/sentry-capture.js");
    capture.setTag("launch_cohort", null);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(init).not.toHaveBeenCalled();
    window.dispatchEvent(new Event("load"));
    await vi.waitFor(() => expect(init).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(setTag).toHaveBeenCalledWith("launch_cohort", null));
  });

  it("with no DSN a report through sentry-capture loads nothing and throws nothing", async () => {
    delete process.env.NEXT_PUBLIC_SENTRY_DSN;
    setReadyState("complete");
    await import("../instrumentation-client.js");
    const capture = await import("../lib/sentry-capture.js");
    expect(() => capture.captureException(new Error("x"))).not.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(init).not.toHaveBeenCalled();
    expect(captureException).not.toHaveBeenCalled();
  });

  it("a page that throws in a loop before load does not queue without bound", async () => {
    setReadyState("loading");
    const capture = await import("../lib/sentry-capture.js");
    for (let i = 0; i < 100; i++) capture.captureMessage(`m${i}`);
    const sdk = { captureException: vi.fn(), captureMessage: vi.fn(), setTag: vi.fn() };
    capture.attachSentry(sdk);
    expect(sdk.captureMessage).toHaveBeenCalledTimes(30);
    expect(sdk.captureMessage).toHaveBeenNthCalledWith(1, "m0");
  });
});

// MEH-2536: @sentry/nextjs injects sentry.client.config.* through webpack only,
// and Next 16 builds with Turbopack — such a file would never run.
it("no webpack-only sentry.client.config.* is left to be mistaken for the live one", () => {
  const root = path.resolve(__dirname, "..");
  for (const f of ["sentry.client.config.js", "sentry.client.config.ts"]) {
    expect(existsSync(path.join(root, f))).toBe(false);
  }
});
