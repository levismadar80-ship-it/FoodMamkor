/**
 * Module:   waitfor-last-check
 * Purpose:  Give every waitFor / findBy* one last look after its 1 s timer
 *           fires, so a paused test worker can't fail a wait whose answer is
 *           already queued (MEH-4431 follow-up, 16/12/2026).
 *           A wait that passed also lets the effects of the render it saw run
 *           (MEH-4853, 26/12/2026).
 * Touches:  replaces `waitFor` on @testing-library/dom's CommonJS module
 *           `dist/wait-for.js`, which every findBy*, waitFor and
 *           waitForElementToBeRemoved reads at call time.
 * Does NOT: lengthen the 1 s budget. The extra look runs on event-loop turns,
 *           not on a clock: work that is not already queued when the timer
 *           fires still fails, with the original error.
 *           A pass does not wait for a second render that an effect starts.
 * Related:  node_modules/@testing-library/dom/dist/wait-for.js handleTimeout
 *           (rejects with no last check) · __tests__/WaitForLastCheck.test.js
 *           (the guard) · .claude/rules/testing-specs.md «MEH-4431».
 *
 * Why: waitFor polls every 50 ms and arms one 1000 ms timer. When the worker
 * pauses (GC, a loaded CI runner) past both, Node runs the two expired timers
 * before the setImmediate task that holds React's next render, so the wait
 * fails at «0 calls» with the answer one turn away (CI run 49590841875).
 * wait-for-expect (which dom-testing-library's old `wait` was built on)
 * counts tries, not a clock, so a pause costs it no check (lib/index.js:
 * maxTries = timeout / interval). dom-testing-library 10.4.1 has no option
 * for a last check, so this patches the export. Undocumented on purpose: nothing
 * documented reaches the callback, and package.json is not ours to patch.
 * If a version moves the function, the guard test goes red, not quiet.
 *
 * A wait the last check saved prints one stderr line naming the test: it was
 * a pause, not a pass on time, and the slow-finds probe logs it too. The
 * callback may run up to 20 more times, so keep it free of side effects (a
 * click inside a waitFor callback repeats on the failure path). Under full
 * fake timers waitFor never times out on its own, so this never runs there.
 *
 * Why the turn after a pass: a findBy* sees new text the moment React draws
 * it, and React runs that render's useEffect one setImmediate later. RTL then
 * waits one setTimeout(0), whose 1 ms can be over before that setImmediate, so
 * on a loaded runner the test went on before the effect: focus had not moved
 * yet (MEH-4853), a new list was not watched yet (MEH-4789). A setImmediate
 * asked for here comes after React's.
 */
// RTL sets its asyncWrapper on import, and re-exports dom's getConfig.
import { getConfig } from "@testing-library/react";
import { createRequire } from "node:module";
import { expect } from "vitest";

const require = createRequire(import.meta.url);
const waitForModule = require("@testing-library/dom/dist/wait-for.js");
const original = waitForModule.waitFor;
// dom's own polls run the callback this way, so a failing getBy* skips the
// pretty-printed DOM until the last error (dist/config.js).
const {
  runWithExpensiveErrorDiagnosticsDisabled: quietly,
} = require("@testing-library/dom/dist/config.js");
// Taken before any test can fake timers: the last look must not wait on a
// faked setImmediate.
const nextTurn = globalThis.setImmediate;
// Turns, not milliseconds. The worst flow measured needed 3 (a 1.1 s stall
// in the ProducerUpdatesButton resume test); 20 turns of ready work take
// well under a millisecond.
const LAST_CHECK_TURNS = 20;
const currentTestName = () => expect.getState().currentTestName ?? "";

// `original` starts inside asyncWrapper: the wrapper puts back the act() flag it
// found, so starting the wait first would leave the flag off after every wait.
function waitThenEffects(callback, options) {
  return getConfig().asyncWrapper(async () => {
    const value = await original(callback, options);
    await new Promise((resolve) => nextTurn(resolve));
    return value;
  });
}

function waitForWithLastCheck(callback, options) {
  return waitThenEffects(callback, options).catch((timeoutError) =>
    // Outside act(), as waitFor itself runs, so React renders on its own
    // scheduler meanwhile.
    getConfig().asyncWrapper(async () => {
      for (let turn = 0; turn < LAST_CHECK_TURNS; turn += 1) {
        await new Promise((resolve) => nextTurn(resolve));
        try {
          const value = await quietly(callback);
          process.stderr.write(
            `[waitfor-last-check] saved after ${turn + 1} turn(s): ${currentTestName()}\n`,
          );
          await new Promise((resolve) => nextTurn(resolve));
          return value;
        } catch {
          // not yet: the next queued turn may finish the work
        }
      }
      throw timeoutError;
    }),
  );
}

waitForWithLastCheck.lastCheckTurns = LAST_CHECK_TURNS;
waitForModule.waitFor = waitForWithLastCheck;
