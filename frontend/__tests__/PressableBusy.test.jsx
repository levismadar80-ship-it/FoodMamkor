// MEH-4467 rule 9: a hand-drawn button shows that it works after a press, and a
// second press does not send again. ui/Button has its own tests.
import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { act, render as rtlRender, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";
import Pressable from "@/components/ui/Pressable";
import IconButton from "@/components/ui/IconButton";
import GoogleButton from "@/components/ui/GoogleButton";

const wrapper = ({ children }) => <NextIntlClientProvider locale="he" messages={he}>{children}</NextIntlClientProvider>;
const render = (ui) => rtlRender(ui, { wrapper });

/** Two buttons on one busy state; the job ends when `done` is called. */
function Pair({ job, A = Pressable }) {
  const [busy, setBusy] = useState(false);
  const run = async () => { setBusy(true); await job(); setBusy(false); };
  return (
    <>
      <A label="אישור" aria-label="אישור" busy={busy} onClick={run} data-testid="a">אישור</A>
      <Pressable busy={busy} onClick={run} data-testid="b">דחייה</Pressable>
    </>
  );
}
const spins = (id) => Boolean(screen.getByTestId(id).querySelector(".button-spinner"));

describe("a hand-drawn button after a press", () => {
  it.each([["Pressable", Pressable], ["IconButton", IconButton]])("%s: only the pressed one spins, both stop taking presses", async (_n, A) => {
    let done;
    const job = vi.fn(() => new Promise((r) => { done = r; }));
    render(<Pair job={job} A={A} />);
    fireEvent.click(screen.getByTestId("a"));
    fireEvent.click(screen.getByTestId("a"));
    fireEvent.click(screen.getByTestId("b"));
    expect(job).toHaveBeenCalledTimes(1);
    expect([spins("a"), spins("b")]).toEqual([true, false]);
    expect(screen.getByTestId("a")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByTestId("b")).toBeDisabled();
    await act(async () => done());
    expect([spins("a"), spins("b")]).toEqual([false, false]);
    expect(screen.getByTestId("b")).toBeEnabled();
  });

  it("a press that only opened a question does not spin when the job starts later", async () => {
    const ui = (busy) => <Pressable busy={busy} onClick={() => {}} data-testid="q">מחיקה</Pressable>;
    const { rerender } = render(ui(false));
    fireEvent.click(screen.getByTestId("q"));
    await act(() => new Promise((r) => { setTimeout(r, 5); }));
    rerender(ui(true));
    expect(spins("q")).toBe(false);
    expect(screen.getByTestId("q")).toBeDisabled();
  });

  it("gives the keyboard focus back after the job", async () => {
    let done;
    render(<Pair job={() => new Promise((r) => { done = r; })} />);
    const a = screen.getByTestId("a");
    a.focus();
    fireEvent.click(a);
    a.blur(); // what a browser does to a button that turns disabled
    await act(async () => done());
    expect(a).toHaveFocus();
  });

  it("Google: `loading` spins, `busy` from another sign-in only greys", () => {
    const { rerender } = render(<GoogleButton onClick={() => {}} label="Google" testId="g" loading />);
    expect(spins("g")).toBe(true);
    rerender(<GoogleButton onClick={() => {}} label="Google" testId="g" busy />);
    expect(spins("g")).toBe(false);
    expect(screen.getByTestId("g")).toBeDisabled();
  });
});
