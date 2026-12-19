// Wait for a mock's next call by the call itself, not by polling a clock
// (MEH-4431 follow-up, 15/12/2026).
//
// `waitFor` polls every 50 ms and fails when its 1 s timer fires, with no
// last check (@testing-library/dom wait-for.js `handleTimeout`). After a
// pause of the test worker (GC, a busy CI runner), Node runs the expired
// timers before the `setImmediate` task that holds React's next render, so a
// flow that still needs renders fails at «0 calls» although the work left
// takes milliseconds. Measured 15/12 on a scratch copy of the
// ProducerUpdatesButton resume test: one 1.1 s pause after the favorites
// answer → red; no pause → the PUT came 10 ms after render.
//
//   const put = nextCall(api.put);   // before the render that leads to it
//   render(...);
//   const [url, body] = await untilCalled(put);
//
// `nextCall` keeps the mock answering as before (its current implementation
// runs). It sets a lasting implementation, not a «once» one: a once left
// unused by a failed test would answer the next test's first call, so the
// test file's beforeEach must set the mock's answer again (vi.clearAllMocks
// keeps implementations). Call it with no «…Once» answer queued: it would
// read that one as the lasting answer. `untilCalled` waits outside act(), as waitFor does, so React renders
// through its own scheduler meanwhile; a plain `await put` would leave those
// renders queued and never resolve. If the call never comes, the test fails
// at the test timeout. It never passes without the call.
import { getConfig } from "@testing-library/react";

/**
 * @param {import("vitest").Mock} mockFn
 * @returns {Promise<any[]>} the arguments of mockFn's next call
 */
export function nextCall(mockFn) {
  const impl = mockFn.getMockImplementation();
  return new Promise((resolve) => {
    mockFn.mockImplementation((...args) => {
      resolve(args);
      return impl ? impl(...args) : undefined;
    });
  });
}

/**
 * @param {Promise<any[]>} call a promise from nextCall
 * @returns {Promise<any[]>}
 */
export function untilCalled(call) {
  return getConfig().asyncWrapper(() => call);
}
