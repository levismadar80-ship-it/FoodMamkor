/**
 * One question before an action that cannot be taken back (lib/use-ask-first.jsx).
 * The states: closed, open, running, done, failed. Copy comes from he.json.
 */
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "../messages/he.json";
import { useAskFirst } from "@/lib/use-ask-first";

function Row({ run, danger }) {
  const { ask, question } = useAskFirst();
  return (
    <>
      <button onClick={() => ask({ title: "למחוק?", body: "אי אפשר לשחזר.", confirm: "מחיקת המתכון", danger, run })}>פח</button>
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
    expect([...row.children].map((el) => el.textContent)).toEqual(["מחיקת המתכון", he.settings.security.common.cancel]);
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

  it("an action that is not a delete keeps the green button", () => {
    open({ run: vi.fn(), danger: false });
    expect(screen.getByTestId("ask-first-confirm").className).not.toContain("danger");
  });
});
