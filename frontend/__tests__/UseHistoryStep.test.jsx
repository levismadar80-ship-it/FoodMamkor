// Sapir 22/12/2026: the phone's own Back returns a step of a multi-step
// screen instead of leaving the page (lib/use-history-step.js). jsdom keeps
// a real session history: pushState / back / popstate run as in a browser.
import { describe, it, expect, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import Pressable from "@/components/ui/Pressable";
import { useHistoryStep } from "@/lib/use-history-step";

function Wizard({ locked = 0, start = 1 }) {
  const [step, setStep] = useState(start);
  const goTo = useHistoryStep({ key: "step", step, setStep, isLocked: (s) => s === locked });
  return (
    <div>
      <p data-testid="step">{step}</p>
      <Pressable onClick={() => goTo(step + 1)}>next</Pressable>
      <Pressable onClick={() => goTo(step - 1)}>back</Pressable>
      <Pressable onClick={() => setStep(9)}>finish</Pressable>
    </div>
  );
}

const shown = () => screen.getByTestId("step").textContent;
const query = () => new URL(window.location.href).searchParams.get("step");
const phoneBack = async (expected) => {
  window.history.back();
  await waitFor(() => expect(shown()).toBe(expected));
};

afterEach(() => {
  window.history.replaceState(null, "", "/he/register/producer");
});

describe("useHistoryStep: the phone's Back walks the steps", () => {
  it("1 step forward, then the phone's Back: the first step, and the address loses ?step", async () => {
    window.history.replaceState(null, "", "/he/register/producer?import=1");
    render(<Wizard />);
    fireEvent.click(screen.getByText("next"));
    expect(shown()).toBe("2");
    expect(query()).toBe("2");
    expect(new URL(window.location.href).searchParams.get("import")).toBe("1");
    expect(window.location.pathname).toBe("/he/register/producer");
    await phoneBack("1");
    expect(query()).toBeNull();
  });

  it("many steps: each Back returns one step, in order", async () => {
    window.history.replaceState(null, "", "/he/register/producer");
    render(<Wizard />);
    for (let i = 0; i < 3; i += 1) fireEvent.click(screen.getByText("next"));
    expect(shown()).toBe("4");
    await phoneBack("3");
    await phoneBack("2");
    await phoneBack("1");
  });

  it("the screen's own «חזרה» goes back through history, so the stack does not grow", async () => {
    window.history.replaceState(null, "", "/he/register/producer");
    render(<Wizard />);
    fireEvent.click(screen.getByText("next"));
    fireEvent.click(screen.getByText("next"));
    fireEvent.click(screen.getByText("back"));
    expect(shown()).toBe("2");
    await waitFor(() => expect(query()).toBe("2"));
    // The phone's Back now lands on step 1, not on the step 3 just left.
    await phoneBack("1");
  });

  it("«חזרה» then «הבא» at once: the late pop does not undo the step forward", async () => {
    window.history.replaceState(null, "", "/he/register/producer");
    render(<Wizard />);
    let pops = 0;
    const count = () => { pops += 1; };
    window.addEventListener("popstate", count);
    fireEvent.click(screen.getByText("next"));
    fireEvent.click(screen.getByText("back"));
    fireEvent.click(screen.getByText("next"));
    expect(shown()).toBe("2");
    // The pop of the in-app «חזרה» has landed; the step forward was pushed after it.
    await waitFor(() => expect(pops).toBe(1));
    window.removeEventListener("popstate", count);
    expect(query()).toBe("2");
    expect(shown()).toBe("2");
    await phoneBack("1");
  });

  it("a screen that opens on a later step (signed in, resumed): Back returns to that step", async () => {
    window.history.replaceState(null, "", "/he/register/producer");
    render(<Wizard start={2} />);
    fireEvent.click(screen.getByText("next"));
    expect(shown()).toBe("3");
    await phoneBack("2");
  });

  it("a key left in the address from an earlier visit is dropped on load", () => {
    window.history.replaceState(null, "", "/he/register/producer?step=4&prefill=x");
    render(<Wizard />);
    expect(shown()).toBe("1");
    expect(query()).toBeNull();
    expect(new URL(window.location.href).searchParams.get("prefill")).toBe("x");
  });

  it("a locked step (a sent form) stays put on the phone's Back", async () => {
    window.history.replaceState(null, "", "/he/register/producer");
    render(<Wizard locked={9} />);
    fireEvent.click(screen.getByText("next"));
    fireEvent.click(screen.getByText("finish"));
    expect(shown()).toBe("9");
    window.history.back();
    await waitFor(() => expect(query()).toBeNull());
    expect(shown()).toBe("9");
  });
});
