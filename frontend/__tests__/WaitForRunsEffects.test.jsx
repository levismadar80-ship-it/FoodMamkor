// MEH-4853: a findBy* that saw a new render is followed by that render's
// effects, also on a loaded runner (helpers/waitfor-last-check.js).
import { useEffect, useRef, useState } from "react";
import { describe, it, expect } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

const TIMER_MS = 5; // longer than the 1 ms of the setTimeout(0) RTL waits
const MICROTASKS = 200; // enough for the wait to resolve and arm that timer

/** Keeps the worker busy after the wait resolved, before the next timers run. */
async function pauseAfterTheWait() {
  for (let i = 0; i < MICROTASKS; i += 1) await Promise.resolve();
  const end = performance.now() + TIMER_MS;
  while (performance.now() < end) {
    // a loaded runner, made on purpose
  }
}

function Saved() {
  const title = useRef(null);
  useEffect(() => title.current.focus(), []);
  return <p ref={title} tabIndex={-1}>saved</p>;
}

function Page({ answer }) {
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    answer.then(() => setSaved(true));
  }, [answer]);
  return saved ? <Saved /> : null;
}

/** Draws the page, answers it, and pauses the worker right after the drawing. */
function drawUnderLoad() {
  let send;
  render(<Page answer={new Promise((resolve) => { send = resolve; })} />);
  new MutationObserver(pauseAfterTheWait).observe(document.body, { childList: true, subtree: true });
  setTimeout(send, 0);
}

describe("a passed wait lets the effects of the render it saw run", () => {
  it("findBy*", async () => {
    drawUnderLoad();
    expect(await screen.findByText("saved")).toHaveFocus();
  });

  it("waitFor", async () => {
    drawUnderLoad();
    await waitFor(() => expect(document.body).toHaveTextContent("saved"));
    expect(screen.getByText("saved")).toHaveFocus();
  });

  it("the act() warnings stay on after a wait that passed and one that failed", async () => {
    await waitFor(() => expect(document.body).toBeInTheDocument());
    expect(globalThis.IS_REACT_ACT_ENVIRONMENT).toBe(true);
    await expect(waitFor(() => expect(1).toBe(2), { timeout: 20 })).rejects.toThrow();
    expect(globalThis.IS_REACT_ACT_ENVIRONMENT).toBe(true);
  });
});
