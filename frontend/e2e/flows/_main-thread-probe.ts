/**
 * Module:   _main-thread-probe
 * Purpose:  When a test fails, say whether the page's own JavaScript was stuck
 *           and where, so a frozen page names its cause instead of «timeout».
 * Touches:  one CDP session per page (Chromium only): Debugger.enable at the
 *           start, Debugger.pause / Runtime.evaluate after a failure. No DOM,
 *           no app code, nothing on a passing test.
 * Does NOT: retry, wait longer or skip anything; a failed test stays failed.
 *           It does not read frames or the GPU process (MEH-4883, PR 7984:
 *           `_layout-settled.ts`), which is the other way a page looks frozen.
 * Related:  _cloudinary-stub.ts (the `page` fixture installs it and calls
 *           `explainFailure` before the stateChecks teardown) ·
 *           _state-checks.ts (`__stateChecksRunNow`, the end-of-test evaluate
 *           that waited 40 s on the same frozen pages).
 * History:  MEH-4854 (creation, 26/12/2026). Three editor tests
 *           (dashboard-edit :286, dashboard-images-contact :263,
 *           dashboard-edit-cards :299) hung the same way on CI: the element
 *           was visible, enabled and stable, the click or fill was sent and
 *           never answered, and the end-of-test evaluate got no answer for
 *           40 s. 420 local runs did not reproduce it.
 *
 * Why the debugger is enabled at the START, not after the failure (measured
 * 26/12 on a page running `while (true) {}`): a CDP command that needs the
 * page's main thread gets no answer while JavaScript is running there, and
 * `Debugger.enable` is one of them. Once the debugger is on, `Debugger.pause`
 * reaches the running loop through a V8 interrupt and returns its stack.
 *
 * The verdicts, as an annotation `main-thread`:
 *   busy: <frame>  JavaScript ran when the test failed and still ran a second
 *                  after its stack was taken; the stack is attached;
 *   slow: <frame>  it did not answer for a second, then finished: a long task,
 *                  not an endless one. The frame can be the timer after it;
 *   idle           the page answers; the hang was not in its JavaScript (input,
 *                  frames, the browser);
 *   loading: <url> no answer, and a page load was still waiting for its server:
 *                  the browser holds every evaluate until it arrives;
 *   no answer      neither a pause nor an evaluate came back, and no page load
 *                  was waiting: blocked outside JavaScript (native code, a
 *                  stopped or hung renderer process). Seen 28/12 on Chromium 160:
 *                  the lost tile job that `chromiumLaunch` in
 *                  playwright.config.ts works around.
 * Only the fixture's own `page` is probed, not a popup or a second tab.
 * Self-test: 00-main-thread-probe-selftest.spec.ts.
 */
import type { CDPSession, Page, Request, TestInfo } from "@playwright/test";

const ANSWER_MS = 3000;
// A page that is not running JavaScript answers an evaluate in milliseconds.
const IDLE_MS = 1000;
const STACK_FRAMES = 15;

type Frame = { functionName: string; url: string; location: { lineNumber: number; columnNumber?: number } };
export type MainThreadProbe = { cdp: CDPSession; requested: boolean; paused: Frame[] | null; loading: string | null };
type Report = Pick<TestInfo, "status" | "expectedStatus" | "annotations" | "attach">;

const within = <T>(p: Promise<T>, ms: number): Promise<T | "no answer"> =>
  Promise.race([p, new Promise<"no answer">((r) => setTimeout(() => r("no answer"), ms))]);

/** Remembers the address of a page load that has not arrived yet. */
function watchPageLoads(page: Page, probe: MainThreadProbe): void {
  page.on("request", (req) => {
    if (req.isNavigationRequest() && isMainFrame(page, req)) probe.loading = req.url();
  });
  page.on("requestfailed", (req) => {
    if (req.isNavigationRequest() && req.url() === probe.loading) probe.loading = null;
  });
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) probe.loading = null;
  });
}

/** `frame()` throws for a page load whose frame is not there yet; that is the main one. */
function isMainFrame(page: Page, req: Request): boolean {
  try {
    return req.frame() === page.mainFrame();
  } catch {
    return true;
  }
}

/** Chromium only; null elsewhere or when CDP cannot attach. Call before the first navigation. */
export async function installMainThreadProbe(page: Page, browserName: string): Promise<MainThreadProbe | null> {
  if (browserName !== "chromium") return null;
  try {
    const cdp = await page.context().newCDPSession(page);
    const probe: MainThreadProbe = { cdp, requested: false, paused: null, loading: null };
    watchPageLoads(page, probe);
    cdp.on("Debugger.paused", (ev: { callFrames: Frame[] }) => {
      // A `debugger;` statement in app code must not stop a passing test.
      if (!probe.requested) {
        cdp.send("Debugger.resume").catch(() => {});
        return;
      }
      probe.paused = ev.callFrames;
    });
    await cdp.send("Debugger.enable");
    return probe;
  } catch {
    return null;
  }
}

const frameLine = (f: Frame) => {
  const file = f.url ? f.url.replace(/^https?:\/\/[^/]+/, "") : "(inline)";
  return `${f.functionName || "(anonymous)"} ${file}:${f.location.lineNumber + 1}:${(f.location.columnNumber ?? 0) + 1}`;
};

/** What the page's main thread was doing; attaches `main-thread` and annotates the verdict. */
export async function explainFailure(page: Page, probe: MainThreadProbe | null, testInfo: Report): Promise<string | null> {
  if (!probe || page.isClosed() || testInfo.status === testInfo.expectedStatus) return null;
  let verdict: string;
  let body: string;
  // An idle page is asked first: a pause on an idle page would stop in the
  // next timer it runs and name that as «busy» (measured 26/12).
  const answers = () => within(probe.cdp.send("Runtime.evaluate", { expression: "1" }).then(() => "ok", () => "refused"), IDLE_MS);
  const alive = await answers();
  if (alive === "ok") {
    verdict = "idle";
    body = "The page answered: its JavaScript was not stuck. Look at input, frames (no-animation-frames) or the browser.";
  } else {
    probe.requested = true;
    const sent = await within(probe.cdp.send("Debugger.pause").then(() => "ok", () => "refused"), ANSWER_MS);
    const deadline = Date.now() + ANSWER_MS;
    while (!probe.paused && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
    if (probe.paused) {
      const frames = probe.paused.slice(0, STACK_FRAMES).map(frameLine);
      probe.requested = false;
      await within(probe.cdp.send("Debugger.resume").catch(() => {}), ANSWER_MS);
      const finished = (await answers()) === "ok";
      verdict = `${finished ? "slow" : "busy"}: ${frames[0] ?? "(no frame)"}`;
      body = `${finished ? "The page did not answer for a second, then its JavaScript finished: a long task." : "JavaScript was running when the test failed, and still ran a second later."} Stack, innermost first:\n${frames.join("\n")}`;
      // The test has already failed: stop the loop, so the rest of the
      // teardown (state checks, closing the page) does not wait on it.
      if (!finished) await within(probe.cdp.send("Runtime.terminateExecution").catch(() => {}), ANSWER_MS);
    } else if (probe.loading) {
      verdict = `loading: ${probe.loading}`;
      body = "A page load was still waiting for its server, and the browser holds every evaluate until it arrives. This does not say the page was stuck.";
    } else {
      verdict = "no answer";
      body = `evaluate: ${alive}; Debugger.pause: ${sent}. No page load was waiting. The page is blocked outside JavaScript (native code, or a stopped or hung renderer).`;
    }
  }
  testInfo.annotations.push({ type: "main-thread", description: verdict });
  await testInfo.attach("main-thread", { body, contentType: "text/plain" });
  // Bounded too: a page that gives no answer does not answer a detach either.
  await within(probe.cdp.detach().catch(() => {}), IDLE_MS);
  return verdict;
}
