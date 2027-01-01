import { test, type Locator } from "@playwright/test";
import { readdirSync, readFileSync } from "node:fs";

/**
 * Module:   _layout-settled
 * Purpose:  Wait until a deep-linked card has stopped moving — for specs that
 *           land on `/producer/dashboard/edit#<anchor>` and then click in it.
 * Does NOT: assert anything. It is a readiness gate, not a check.
 * History:  MEH-3449 (creation).
 *
 * WHY. A `#<anchor>` on the edit page is resolved in steps, not at once
 * (app/[locale]/producer/dashboard/edit/page.js, applyHash): the card opens,
 * the page switches to the card's group (`router.replace(?group=…)`), the
 * other groups' sections collapse, the group's back link appears, and a smooth
 * `scrollIntoView` runs. The card is visible — so `toBeVisible()` passes —
 * from the first step. Measured locally on the contact-channels test, the
 * card kept moving for ~200 ms after that, in four separate layout shifts
 * (PerformanceObserver "layout-shift", e.g. #questions and #payment-info
 * collapsing 123→0 and 84→0 px), and the spec's click landed between them.
 *
 * Playwright checks the hit target on the FIRST pointer event of a click only
 * (`setupHitTargetInterceptor` in playwright-core: `result` is computed once,
 * from the first event). When a shift lands between mousedown and mouseup, the
 * mouseup hits another element, the browser fires `click` on their common
 * ancestor, the button's handler never runs — and Playwright still reports the
 * click as done. That is MEH-3449 («the PUT never left the browser») and the
 * order-window cap flake (a third range never appeared after two «add»
 * clicks): a millisecond window inside a ~200 ms settle, so rare; a retry
 * passes. On a loaded CI runner the steps spread out, which widens it.
 *
 * HOW. The element's viewport box, the scroll offset and the document height,
 * unchanged for `frames` consecutive animation frames. Ten frames (~160 ms)
 * outlasts the gap between two of the steps above. It detects quiet, not "the
 * deep link finished": callers that open a deep link first wait for the URL to
 * carry `?group=` (the resolver's last navigation), then for quiet.
 */
/**
 * NO FRAMES (26/12, PR #7975 run, spec manual/dashboard-products row 43). A page
 * can get no animation frame at all while its timers and scripts run. The trace
 * showed this gate passing on the 100 ms timer only, then Playwright's click
 * waiting 20 s for "stable": its stability check counts animation frames, so
 * with none it never answers. Locally, stopping Chromium's GPU process (it holds
 * the display compositor) gives exactly that log. What stops it on a CI runner
 * is not known yet. So when a whole wait passes without one frame, the test
 * gets an attachment «no-animation-frames» (frame and timer counts, visibility,
 * and the state of every GPU process on the machine) and a «compositor-stall»
 * annotation. It fails nothing by itself: the click after it still fails as
 * before, now with the evidence that names the cause.
 */
export async function layoutSettled(target: Locator, frames = 10): Promise<void> {
  const r = await target.evaluate(
    (el, n) =>
      new Promise<{ rafTicks: number; timerTicks: number; visibility: string; hasFocus: boolean }>((resolve, reject) => {
        let last = "";
        let same = 0;
        let rafTicks = 0;
        let timerTicks = 0;
        // A timer, not a check inside tick, so the gate fails by name instead of
        // waiting out the test timeout.
        const timer = setTimeout(
          () => reject(new Error(`layout still moving after 10 s (last ${last}; frames ${rafTicks}, timer ticks ${timerTicks})`)),
          10_000,
        );
        // The next frame, or 100 ms when the browser draws none: on 26/12 (#7893)
        // a page got no frame at all in 10 s, and the gate called it «moving».
        const next = () => {
          let done = false;
          const once = () => {
            if (done) return;
            done = true;
            tick();
          };
          // Every frame counts, also one that comes after the timer: a slow
          // frame is still a frame, and only zero frames is the stall.
          requestAnimationFrame(() => {
            rafTicks++;
            once();
          });
          setTimeout(() => {
            if (!done) timerTicks++;
            once();
          }, 100);
        };
        const tick = () => {
          const r = el.getBoundingClientRect();
          const sig = `${r.top}|${r.left}|${r.height}|${r.width}|${window.scrollY}|${document.documentElement.scrollHeight}`;
          same = sig === last ? same + 1 : 0;
          last = sig;
          if (same >= n) {
            clearTimeout(timer);
            return resolve({ rafTicks, timerTicks, visibility: document.visibilityState, hasFocus: document.hasFocus() });
          }
          next();
        };
        next();
      }),
    frames,
  );
  if (r.rafTicks === 0) await reportNoFrames(r);
}

/** What each GPU process on the machine is doing. Linux /proc only; elsewhere,
 *  or with no GPU process, the list is empty. `threads` says what every thread
 *  waits on (name, state, kernel wait point; «?» = not readable, «0» = not
 *  waiting or hidden). It is what found the cause in a public report of the same
 *  symptom (kirana-ui PR 339: the GPU main thread waited on a silent display). */
function gpuProcesses() {
  const read = (path: string) => {
    try {
      return readFileSync(path, "utf8").trim();
    } catch {
      return "?";
    }
  };
  const list = (path: string) => {
    try {
      return readdirSync(path).filter((p) => /^\d+$/.test(p));
    } catch {
      return [];
    }
  };
  const uptime = Number.parseFloat(read("/proc/uptime"));
  return list("/proc")
    .filter((pid) => read(`/proc/${pid}/cmdline`).includes("--type=gpu-process"))
    .map((pid) => {
      // Fields 3-22 of stat: state, parent pid, …, CPU ticks, start time (last).
      const stat = (read(`/proc/${pid}/stat`).split(") ").pop() ?? "").split(" ").slice(0, 20);
      const threads = list(`/proc/${pid}/task`).map((tid) => {
        const t = `/proc/${pid}/task/${tid}`;
        const state = (read(`${t}/stat`).split(") ").pop() ?? "").split(" ")[0];
        return `${read(`${t}/comm`)} ${state} ${read(`${t}/wchan`)}`;
      });
      // 100 ticks a second on every Linux this runs on.
      return { pid, ageSeconds: Math.round(uptime - Number(stat[19]) / 100), stat: stat.join(" "), threads };
    });
}

async function reportNoFrames(r: object): Promise<void> {
  const body = JSON.stringify({ ...r, gpu: gpuProcesses(), at: new Date().toISOString() }, null, 2);
  await test.info().attach("no-animation-frames", { body, contentType: "application/json" });
  // Also in the job log: a sandbox can't download the report, and the reporter
  // prints no JSON attachment (30/12, run 52695699856). As the load guard does.
  console.log(`no-animation-frames (MEH-4883), "${test.info().title}":\n${body}`);
  test.info().annotations.push({ type: "compositor-stall", description: "0 animation frames during layoutSettled" });
}
