// MEH-4431 follow-up: waitFor / findBy* get one last look after their timer
// (helpers/waitfor-last-check.js, loaded by setup.js).
import { describe, it, expect, afterEach } from "vitest";
import { waitFor, screen } from "@testing-library/react";

const PAUSE_MS = 1100; // past waitFor's 1000 ms budget
const FIRST_TICK_MS = 10;

function pauseWorker(ms) {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    // a GC or a loaded runner, made on purpose
  }
}

// The pause runs in an immediate (where React renders), and the answer is
// queued for the next one. The next loop turn runs its timers first, with the
// clock now past both of waitFor's timers, as on CI.
function answerAfterPause(answer) {
  setTimeout(() => {
    setImmediate(() => {
      pauseWorker(PAUSE_MS);
      setImmediate(answer);
    });
  }, FIRST_TICK_MS);
}

describe("waitFor gets a last check after a paused worker", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("waitFor passes when the answer was queued while the worker was paused", async () => {
    let ready = false;
    answerAfterPause(() => {
      ready = true;
    });
    await waitFor(() => expect(ready).toBe(true));
  });

  it("findBy* passes the same way (query-helpers.js reads the patched waitFor)", async () => {
    answerAfterPause(() => {
      document.body.innerHTML = "<p>arrived</p>";
    });
    expect(await screen.findByText("arrived")).toBeTruthy();
  });

  it("still fails, with the waited-for error, when the answer never comes", async () => {
    await expect(waitFor(() => expect("never").toBe("ready"))).rejects.toThrow(
      /never/,
    );
  });
});
