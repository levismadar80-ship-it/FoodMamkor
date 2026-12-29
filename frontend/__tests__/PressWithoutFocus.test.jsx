/**
 * MEH-4467 — an iPhone gives a tapped button no focus, so a window that keeps
 * document.activeElement as its opener keeps <body> and has nowhere to return.
 * Every press here is a click with no focus() before it, as Safari does.
 */
import { useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "../messages/he.json";
import useDialogFocus, { useDialogEscape } from "@/hooks/useDialogFocus";
import AccountSheet from "@/components/AccountSheet";
import Lightbox from "@/components/Lightbox";
import Pressable from "@/components/ui/Pressable";
import { copyText } from "@/lib/clipboard";
import { useAskFirst } from "@/lib/use-ask-first";
import { useFocusReturn } from "@/lib/use-focus-return";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
  usePathname: () => "/",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));
vi.mock("@/lib/use-my-orders-nav-gate", () => ({ useMyOrdersNavGate: () => false }));

const tap = (el, detail = 1) => fireEvent.click(el, { detail });
const escape = () => act(() => { fireEvent.keyDown(window, { key: "Escape" }); });
const intl = (ui) => render(<NextIntlClientProvider locale="he" messages={he}>{ui}</NextIntlClientProvider>);

function Panel({ name, onClose, fallback, children }) {
  const ref = useRef(null);
  useDialogFocus(ref, true, fallback);
  useDialogEscape(true, onClose);
  return (
    <div ref={ref} role="dialog" aria-modal="true" aria-label={name}>
      <Pressable onClick={onClose}>{`close ${name}`}</Pressable>
      {children}
    </div>
  );
}

function Page({ onOpen }) {
  const [open, setOpen] = useState("");
  const [row, setRow] = useState("on");
  const headline = useRef(null);
  return (
    <main tabIndex={-1} data-testid="main">
      <h1 tabIndex={-1} ref={headline}>headline</h1>
      <input aria-label="field" />
      {row !== "gone" && <Pressable disabled={row === "off"} onClick={() => { setOpen("one"); onOpen?.(); }}>opener</Pressable>}
      <Pressable>other</Pressable>
      <Pressable onClick={() => setTimeout(() => setOpen("one"), 50)}>later</Pressable>
      {open !== "" && (
        <Panel key={open} name={open} onClose={() => setOpen("")} fallback={() => headline.current}>
          <Pressable onClick={() => setRow("gone")}>remove</Pressable>
          <Pressable onClick={() => setRow("off")}>disable</Pressable>
          <Pressable onClick={() => setOpen("two")}>swap</Pressable>
          <Nested />
        </Panel>
      )}
    </main>
  );
}

function Nested() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable onClick={() => setOpen(true)}>nested</Pressable>
      {open && <Panel name="inner" onClose={() => setOpen(false)} />}
    </>
  );
}

const by = (text) => screen.getByText(text);

describe("a window opened by a press that took no focus", () => {
  it("returns to the pressed button, from the page and from a focused <main>", () => {
    render(<Page />);
    tap(by("opener"));
    expect(by("close one")).toHaveFocus();
    escape();
    expect(by("opener")).toHaveFocus();
    // Safari may focus the nearest focusable parent of the button instead
    screen.getByTestId("main").focus();
    tap(by("opener"), 0);
    escape();
    expect(by("opener")).toHaveFocus();
  });

  it("goes to the fallback when the button left the page or is off", () => {
    const { unmount } = render(<Page />);
    tap(by("opener"));
    tap(by("remove"));
    escape();
    expect(by("headline")).toHaveFocus();
    unmount();
    render(<Page />);
    tap(by("opener"));
    tap(by("disable"));
    escape();
    expect(by("headline")).toHaveFocus();
  });

  it("goes to the fallback when nothing was pressed: it opened by itself", () => {
    function Alone() {
      const [open, setOpen] = useState(true);
      const place = useRef(null);
      return <><h1 tabIndex={-1} ref={place}>place</h1>{open && <Panel name="alone" onClose={() => setOpen(false)} fallback={() => place.current} />}</>;
    }
    render(<Alone />);
    escape();
    expect(by("place")).toHaveFocus();
  });

  it("the button wins over a field typed in before it, and Enter in a field is the field's", () => {
    render(<Page />);
    screen.getByLabelText("field").focus();
    tap(by("opener"));
    escape();
    expect(by("opener")).toHaveFocus();
    screen.getByLabelText("field").focus();
    tap(by("opener"), 0); // what Enter does: a click with detail 0
    escape();
    expect(screen.getByLabelText("field")).toHaveFocus();
  });

  it("a press is forgotten once the focus went on to somewhere else", () => {
    vi.useFakeTimers();
    try {
      render(<Page />);
      tap(by("later"));
      screen.getByLabelText("field").focus();
      act(() => { vi.advanceTimersByTime(60); });
      escape();
      expect(screen.getByLabelText("field")).toHaveFocus();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a window inside a window returns to its own button, a swapped one to the first", () => {
    render(<Page />);
    tap(by("opener"));
    tap(by("nested"));
    escape();
    expect(by("nested")).toHaveFocus();
    tap(by("swap"));
    expect(by("close two")).toHaveFocus();
    escape();
    expect(by("opener")).toHaveFocus();
  });
});

describe("the windows that keep their own opener", () => {
  function Toggle({ children }) {
    const [open, setOpen] = useState(false);
    return <><Pressable onClick={() => setOpen(true)}>opener</Pressable>{children(open, () => setOpen(false))}</>;
  }
  const Returned = ({ open }) => { useFocusReturn(open); return null; };

  it.each([
    ["useFocusReturn", (open, close) => <><Returned open={open} />{open && <Pressable onClick={close}>x</Pressable>}</>, () => tap(by("x"))],
    ["AccountSheet", (open, close) => <AccountSheet open={open} onClose={close} user={null} logout={() => {}} />, () => act(() => { fireEvent.keyDown(document, { key: "Escape" }); })],
    ["Lightbox", (open, close) => open && <Lightbox images={["https://res.cloudinary.com/demo/a.jpg"]} startIndex={0} onClose={close} />, escape],
  ])("%s", (_name, children, close) => {
    intl(<Toggle>{children}</Toggle>);
    tap(by("opener"));
    close();
    expect(by("opener")).toHaveFocus();
  });

  it("a question whose row was deleted returns to the row's section", async () => {
    function Rows() {
      const { ask, question } = useAskFirst();
      const [there, setThere] = useState(true);
      return (
        <main data-testid="page">
          <section data-testid="section">
            {there && <Pressable onClick={() => ask({ title: "למחוק?", confirm: "מחיקה", run: async () => setThere(false) })}>bin</Pressable>}
          </section>
          {question}
        </main>
      );
    }
    intl(<Rows />);
    tap(by("bin"));
    await act(async () => { tap(screen.getByTestId("ask-first-confirm")); });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByTestId("section")).toHaveFocus();
  });

  describe("the old way of copying", () => {
    beforeEach(() => { document.execCommand = () => true; });
    afterEach(() => { delete document.execCommand; });
    it("gives the focus back to the copy button", async () => {
      render(<Pressable onClick={() => copyText("x")}>copy</Pressable>);
      await act(async () => { tap(by("copy")); });
      expect(by("copy")).toHaveFocus();
    });
  });
});
