// Sapir 22/12/2026: the phone's own Back returns a step of a multi-step
// screen instead of leaving the page (lib/use-history-step.js). jsdom keeps
// a real session history: pushState / back / popstate run as in a browser.
import { describe, it, expect, afterEach, vi } from "vitest";
import { Activity, useState } from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import Pressable from "@/components/ui/Pressable";
import { useHistoryStep } from "@/lib/use-history-step";

function Wizard({ locked = 0, start = 1, onPop = undefined }) {
  const [step, setStep] = useState(start);
  const goTo = useHistoryStep({ key: "step", step, setStep, isLocked: (s) => s === locked, onPop });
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

  it("a key left in the address from an earlier visit is dropped on load", async () => {
    window.history.replaceState(null, "", "/he/register/producer?step=4&prefill=x");
    render(<Wizard />);
    expect(shown()).toBe("1");
    await waitFor(() => expect(query()).toBeNull());
    expect(new URL(window.location.href).searchParams.get("prefill")).toBe("x");
  });

  it("a locked step (a sent form): one Back leaves the page, past the form's own steps", async () => {
    window.history.replaceState(null, "", "/he/join");
    window.history.pushState(null, "", "/he/register/producer");
    render(<Wizard locked={9} />);
    fireEvent.click(screen.getByText("next"));
    fireEvent.click(screen.getByText("next"));
    fireEvent.click(screen.getByText("finish"));
    expect(shown()).toBe("9");
    window.history.back();
    await waitFor(() => expect(window.location.pathname).toBe("/he/join"));
    expect(shown()).toBe("9");
  });

  it("onPop runs on the phone's Back only, so a step's error does not follow the visitor", async () => {
    window.history.replaceState(null, "", "/he/register/producer");
    const onPop = vi.fn();
    render(<Wizard onPop={onPop} />);
    fireEvent.click(screen.getByText("next"));
    fireEvent.click(screen.getByText("next"));
    fireEvent.click(screen.getByText("back"));
    await waitFor(() => expect(query()).toBe("2"));
    expect(onPop).not.toHaveBeenCalled();
    await phoneBack("1");
    expect(onPop).toHaveBeenCalledOnce();
  });

  // React keeps the page mounted and hidden when a link leaves it
  // (cacheComponents): the step and the hook's list are still there on return.
  function KeptAlive({ shownPage = true }) {
    return <Activity mode={shownPage ? "visible" : "hidden"}><Wizard /></Activity>;
  }

  it("left in the middle by a link and opened again by a new link: «חזרה» stays in the form", async () => {
    window.history.replaceState(null, "", "/he/register/producer");
    const { rerender } = render(<KeptAlive />);
    fireEvent.click(screen.getByText("next"));
    fireEvent.click(screen.getByText("next"));
    rerender(<KeptAlive shownPage={false} />);
    window.history.pushState(null, "", "/he/terms");
    window.history.pushState(null, "", "/he/register/producer");
    rerender(<KeptAlive />);
    expect(shown()).toBe("3");
    fireEvent.click(screen.getByText("back"));
    expect(shown()).toBe("2");
    await new Promise((r) => setTimeout(r, 30));
    expect(window.location.pathname).toBe("/he/register/producer");
    // The step it was opened on is the entry under this one.
    await phoneBack("3");
  });

  it("left by a link and returned to with the phone's Back: the step's own entry is kept, and Back goes on", async () => {
    window.history.replaceState(null, "", "/he/register/producer");
    const { rerender } = render(<KeptAlive />);
    fireEvent.click(screen.getByText("next"));
    fireEvent.click(screen.getByText("next"));
    rerender(<KeptAlive shownPage={false} />);
    window.history.pushState(null, "", "/he/terms");
    window.history.back();
    await waitFor(() => expect(window.location.pathname).toBe("/he/register/producer"));
    rerender(<KeptAlive />);
    await new Promise((r) => setTimeout(r, 30));
    expect(query()).toBe("3");
    await phoneBack("2");
  });

  it("loaded again on a later step: one Back goes past the steps made before the reload", async () => {
    window.history.replaceState(null, "", "/he/join");
    window.history.pushState(null, "", "/he/register/producer");
    const { unmount } = render(<Wizard />);
    for (let i = 0; i < 3; i += 1) fireEvent.click(screen.getByText("next"));
    unmount();
    render(<Wizard />);
    await waitFor(() => expect(query()).toBeNull());
    window.history.back();
    // The page's first entry has no key; the entries between are stepped over.
    await waitFor(() => expect(query()).toBeNull());
    await new Promise((r) => setTimeout(r, 50));
    expect(window.location.pathname + window.location.search).toBe("/he/register/producer");
    expect(shown()).toBe("1");
  });

  it("a pop that stays on the same step (a dialog closed by Back) leaves the step and its error alone", async () => {
    window.history.replaceState(null, "", "/he/register/producer");
    const onPop = vi.fn();
    render(<Wizard onPop={onPop} />);
    fireEvent.click(screen.getByText("next"));
    window.history.pushState(null, "", window.location.href);
    window.history.back();
    await new Promise((r) => setTimeout(r, 30));
    expect(shown()).toBe("2");
    expect(onPop).not.toHaveBeenCalled();
  });
});

// The sign-up has two stacks on one page: the import screens (?way=) below
// the form's steps (?step=). A sent form is left with one press, past both.
describe("useHistoryStep: two stacks on one page", () => {
  function Two() {
    const [way, setWay] = useState("form");
    const [step, setStep] = useState(1);
    const sent = step === 9;
    // The page's own order (RegisterProducerClient): the steps, then the screens.
    const goStep = useHistoryStep({ key: "step", step, setStep, isLocked: (s) => s === 9 });
    const goWay = useHistoryStep({ key: "way", step: way, setStep: setWay, parse: (raw) => raw, isLocked: () => sent });
    return (
      <div>
        <p data-testid="step">{`${way}:${step}`}</p>
        <Pressable onClick={() => goWay("choose")}>choose</Pressable>
        <Pressable onClick={() => goWay("form")}>form</Pressable>
        <Pressable onClick={() => goWay("link")}>link</Pressable>
        <Pressable onClick={() => goStep(step + 1)}>next</Pressable>
        <Pressable onClick={() => setStep(9)}>finish</Pressable>
      </div>
    );
  }
  const start = () => {
    window.history.replaceState(null, "", "/he/earlier");
    for (const path of ["/he/before", "/he/register/producer"]) window.history.pushState(null, "", path);
    render(<Two />);
    for (const name of ["choose", "link", "form", "next", "next"]) fireEvent.click(screen.getByText(name));
    expect(shown()).toBe("form:3");
  };

  it("each Back moves one of them, in the order they were opened", async () => {
    start();
    await phoneBack("form:2");
    await phoneBack("form:1");
    await phoneBack("link:1");
    await phoneBack("choose:1");
    await phoneBack("form:1");
    expect(window.location.search).toBe("");
  });

  it("the sent form: one Back leaves the page", async () => {
    start();
    fireEvent.click(screen.getByText("finish"));
    window.history.back();
    await waitFor(() => expect(window.location.pathname).toBe("/he/before"));
    // and not one page further: each stack steps over its own entries only
    await new Promise((r) => { setTimeout(r, 50); });
    expect(window.location.pathname).toBe("/he/before");
    expect(shown()).toBe("form:9");
  });
});
