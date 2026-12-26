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
 * The three verdicts, as an annotation `main-thread`:
 *   busy: <stack>  JavaScript was running and did not stop (a page bug: the
 *                  stack names the function);
 *   idle           the page answers; the hang was not in its JavaScript (input,
 *                  frames, the browser);
 *   no answer      neither a pause nor an evaluate came back: the page is
 *                  blocked outside JavaScript (native code, a stopped or
 *                  hung renderer process).
 */
import type { CDPSession, Page, TestInfo } from "@playwright/test";

const ANSWER_MS = 3000;
// A page that is not running JavaScript answers an evaluate in milliseconds.
const IDLE_MS = 1000;
const STACK_FRAMES = 15;

type Frame = { functionName: string; url: string; location: { lineNumber: number; columnNumber?: number } };
export type MainThreadProbe = { cdp: CDPSession; requested: boolean; paused: Frame[] | null };

const within = <T>(p: Promise<T>, ms: number): Promise<T | "no answer"> =>
  Promise.race([p, new Promise<"no answer">((r) => setTimeout(() => r("no answer"), ms))]);

/** Chromium only; null elsewhere or when CDP cannot attach. Call before the first navigation. */
export async function installMainThreadProbe(page: Page, browserName: string): Promise<MainThreadProbe | null> {
  if (browserName !== "chromium") return null;
  try {
    const cdp = await page.context().newCDPSession(page);
    const probe: MainThreadProbe = { cdp, requested: false, paused: null };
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
export async function explainFailure(page: Page, probe: MainThreadProbe | null, testInfo: TestInfo): Promise<string | null> {
  if (!probe || page.isClosed() || testInfo.status === testInfo.expectedStatus) return null;
  let verdict: string;
  let body: string;
  // An idle page is asked first: a pause on an idle page would stop in the
  // next timer it runs and name that as «busy» (measured 26/12).
  const alive = await within(probe.cdp.send("Runtime.evaluate", { expression: "1" }).then(() => "ok", () => "refused"), IDLE_MS);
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
      verdict = `busy: ${frames[0] ?? "(no frame)"}`;
      body = `JavaScript was running when the test failed. Stack, innermost first:\n${frames.join("\n")}`;
      // The test has already failed: stop the loop, so the rest of the
      // teardown (state checks, closing the page) does not wait on it.
      await within(probe.cdp.send("Runtime.terminateExecution").catch(() => {}), ANSWER_MS);
      await within(probe.cdp.send("Debugger.resume").catch(() => {}), ANSWER_MS);
    } else {
      verdict = "no answer";
      body = `evaluate: ${alive}; Debugger.pause: ${sent}. The page is blocked outside JavaScript (native code, or a stopped or hung renderer).`;
    }
  }
  testInfo.annotations.push({ type: "main-thread", description: verdict });
  await testInfo.attach("main-thread", { body, contentType: "text/plain" });
  await probe.cdp.detach().catch(() => {});
  return verdict;
}
