/**
 * One question before an action that cannot be taken back (lib/use-ask-first.jsx).
 * The states: closed, open, running, done, failed. Copy comes from he.json.
 */
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "../messages/he.json";
import { getToasts } from "@/lib/toast";
import { useAskFirst } from "@/lib/use-ask-first";

function Row({ run, danger, cancels }) {
  const { ask, question } = useAskFirst();
  return (
    <>
      <button onClick={() => ask({ title: "למחוק?", body: "אי אפשר לשחזר.", confirm: "מחיקת המתכון", danger, cancels, run })}>פח</button>
      {question}
    </>
  );
}
const open = (props) => {
  render(<NextIntlClientProvider locale="he" messages={he}><Row {...props} /></NextIntlClientProvider>);
  const trigger = screen.getByText("פח");
  trigger.focus();
  fireEvent.click(trigger);
  return trigger;
};

describe("useAskFirst", () => {
  it("the press only asks: the action has not run, the focus is on «ביטול»", () => {
    const run = vi.fn();
    open({ run });
    expect(run).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "למחוק?" })).toHaveTextContent("אי אפשר לשחזר.");
    expect(screen.getByTestId("ask-first-cancel")).toHaveFocus();
  });

  it("the action comes first, the cancel after it, in one row of equal buttons", () => {
    open({ run: vi.fn() });
    const row = screen.getByTestId("ask-first-confirm").parentElement;
    expect(row).toHaveAttribute("data-action-row");
    expect(within(row).getAllByRole("button").map((el) => el.textContent)).toEqual(["מחיקת המתכון", he.settings.security.common.cancel]);
  });

  it("«ביטול» and Escape close it, nothing runs and the focus goes back", () => {
    const run = vi.fn();
    const trigger = open({ run });
    fireEvent.click(screen.getByTestId("ask-first-cancel"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger).toHaveFocus();
    fireEvent.click(trigger);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(run).not.toHaveBeenCalled();
  });

  it("while it runs a second press does nothing and Escape does not close; then it closes", async () => {
    let done = () => {};
    const run = vi.fn(() => new Promise((ok) => { done = ok; }));
    open({ run });
    fireEvent.click(screen.getByTestId("ask-first-confirm"));
    fireEvent.click(screen.getByTestId("ask-first-confirm"));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(run).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("ask-first-cancel")).toBeDisabled();
    await act(async () => done());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("an action that throws closes the question and says so in a toast", async () => {
    open({ run: () => Promise.reject({ response: { status: 409, data: { detail: "כבר נמחק" } } }) });
    fireEvent.click(screen.getByTestId("ask-first-confirm"));
    await waitFor(() => expect(getToasts().at(-1)).toMatchObject({ message: "כבר נמחק", type: "error" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a cancel is backed out of with «חזרה», never a second «ביטול»", () => {
    open({ run: vi.fn(), cancels: true });
    expect(screen.getByTestId("ask-first-cancel")).toHaveTextContent(he.dashboard.producer.orders.actions.back);
  });

  it("the dialog is in <body>, so a card's own spacing cannot move it", () => {
    open({ run: vi.fn() });
    expect(screen.getByRole("dialog").parentElement?.parentElement).toBe(document.body);
  });

  it("when the pressed row is gone, focus goes to the section it was in", async () => {
    function List() {
      const { ask, question } = useAskFirst();
      const [gone, setGone] = useState(false);
      return <section data-testid="list">{!gone && <button onClick={() => ask({ title: "למחוק?", confirm: "מחיקה", run: () => setGone(true) })}>פח</button>}{question}</section>;
    }
    render(<NextIntlClientProvider locale="he" messages={he}><List /></NextIntlClientProvider>);
    screen.getByText("פח").focus();
    fireEvent.click(screen.getByText("פח"));
    fireEvent.click(screen.getByTestId("ask-first-confirm"));
    await waitFor(() => expect(screen.getByTestId("list")).toHaveFocus());
  });

  it("an action that is not a delete keeps the green button", () => {
    open({ run: vi.fn(), danger: false });
    expect(screen.getByTestId("ask-first-confirm").className).not.toContain("danger");
  });
});
