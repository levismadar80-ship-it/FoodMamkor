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
vi.mock("@sentry/nextjs", () => ({
  init: (...args) => init(...args),
  captureException: (...args) => captureException(...args),
  addIntegration: () => {},
  replayIntegration: () => ({}),
  captureRouterTransitionStart: (...args) => routerStart(...args),
}));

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
    routerStart.mockClear();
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
    // Our own E2E runs (navigator.webdriver) are dropped, errors and transactions.
    expect(o.beforeSend({ message: "x" }), "control: a real visitor's event is sent").not.toBeNull();
    Object.defineProperty(navigator, "webdriver", { value: true, configurable: true });
    expect(o.beforeSend({ message: "x" })).toBeNull();
    expect(o.beforeSendTransaction({ transaction: "/x" })).toBeNull();
    delete navigator.webdriver;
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
