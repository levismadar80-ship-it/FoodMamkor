import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { act, render, screen, fireEvent } from "@testing-library/react";
import Button, { buttonLook } from "@/components/ui/Button";

// ui/Button is a presentational atom (MEH-602). Its one next-intl read is the
// loading aria-label, a11y.button_loading (MEH-3158); the mock serves the real
// Hebrew message so the label assertion below reads what users hear.
vi.mock("next-intl", async () => {
  const { createTranslator } = await vi.importActual("next-intl");
  const he = (await import("@/messages/he.json")).default;
  return { useTranslations: (ns) => createTranslator({ locale: "he", messages: he, namespace: ns }) };
});
describe("ui/Button", () => {
  it("renders children inside a real <button> with type=button by default", () => {
    render(<Button>שמירה</Button>);
    const btn = screen.getByRole("button", { name: "שמירה" });
    expect(btn).toBeInTheDocument();
    expect(btn).toHaveAttribute("type", "button");
  });

  it("forwards an explicit type (e.g. submit)", () => {
    render(<Button type="submit">שלח</Button>);
    expect(screen.getByRole("button")).toHaveAttribute("type", "submit");
  });

  it("applies the primary variant classes by default", () => {
    render(<Button>פעולה</Button>);
    expect(screen.getByRole("button").className).toContain("bg-action-primary");
  });

  it("applies the requested variant classes", () => {
    render(<Button variant="outlined">פעולה</Button>);
    expect(screen.getByRole("button").className).toContain("border-action-primary");
  });

  it("falls back to the primary variant for an unknown variant", () => {
    render(<Button variant="nope">פעולה</Button>);
    expect(screen.getByRole("button").className).toContain("bg-action-primary");
  });

  it("applies the requested size and keeps a ≥44px touch target", () => {
    render(<Button size="lg">גדול</Button>);
    const cls = screen.getByRole("button").className;
    expect(cls).toContain("min-h-[48px]");
  });

  it("falls back to the md size for an unknown size", () => {
    render(<Button size="huge">x</Button>);
    expect(screen.getByRole("button").className).toContain("min-h-touch");
  });

  it("fires onClick when enabled", () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>לחצי</Button>);
    fireEvent.click(screen.getByRole("button"));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("is disabled (and unclickable) when disabled", () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        לחצי
      </Button>,
    );
    const btn = screen.getByRole("button");
    expect(btn).toBeDisabled();
    fireEvent.click(btn);
    expect(onClick).not.toHaveBeenCalled();
  });

  describe("loading state", () => {
    it("sets aria-busy, the gerund aria-label, and disables the button", () => {
      render(<Button loading>שמירה</Button>);
      const btn = screen.getByRole("button");
      expect(btn).toHaveAttribute("aria-busy", "true");
      expect(btn).toHaveAttribute("aria-label", "בטעינה…");
      expect(btn).toBeDisabled();
    });

    // Sapir 23/12/2026: the label keeps its place unseen under the spinner, so
    // the button does not change width. (The width itself is measured in a real
    // browser: jsdom has no layout.)
    it("keeps the label and both icons in place, unseen", () => {
      render(
        <Button loading leadingIcon={<i data-testid="lead" />} trailingIcon={<i data-testid="trail" />}>
          המשך
        </Button>,
      );
      const held = screen.getByText("המשך");
      expect(held).toHaveClass("invisible");
      expect(held).toContainElement(screen.getByTestId("lead"));
      expect(held).toContainElement(screen.getByTestId("trail"));
      expect(held.innerHTML).not.toContain("button-spinner");
      // the logo's five seeds, in the button's own colour (Sapir 23/12/2026)
      const [mark, ...rest] = screen.getByRole("button").innerHTML.match(/<svg[^>]*button-spinner[^>]*>/g);
      expect(rest).toEqual([]);
      expect(screen.getByRole("button").innerHTML.match(/<path /g)).toHaveLength(5);
      expect(mark).toContain('fill="currentColor"');
      expect(mark).toContain('aria-hidden="true"');
    });

    it("is not dimmed while it works; a disabled button is", () => {
      const { rerender } = render(<Button loading>שמירה</Button>);
      expect(screen.getByRole("button").className).not.toContain("opacity-50");
      rerender(<Button disabled>שמירה</Button>);
      expect(screen.getByRole("button").className).toContain("disabled:opacity-50");
    });

    it("loadingLabel names the button in place of the generic label", () => {
      render(<Button loading loadingLabel="בשמירה…">שמירה</Button>);
      expect(screen.getByRole("button", { name: "בשמירה…" })).toHaveAttribute("aria-busy", "true");
    });

    it("loadingText is seen, replaces the label and is the button's name", () => {
      render(<Button loading loadingText="קוראים את התפריט…">בחירת קובץ</Button>);
      const btn = screen.getByRole("button", { name: "קוראים את התפריט…" });
      expect(btn).toHaveTextContent("קוראים את התפריט…");
      expect(btn).not.toHaveAttribute("aria-label");
      expect(screen.queryByText("בחירת קובץ")).toBeNull();
      expect(btn.innerHTML).not.toContain("invisible");
    });

    it("never adds the `relative` utility, which would beat a caller's `absolute`", () => {
      render(<Button loading className="absolute top-0">שמירה</Button>);
      expect(screen.getByRole("button").className.split(" ")).not.toContain("relative");
    });
  });

  describe("saved state", () => {
    it("shows the saved text, undimmed even when the form is clean again", () => {
      render(<Button saved savedText="נשמר" disabled>שמירה</Button>);
      const btn = screen.getByRole("button", { name: "נשמר" });
      expect(btn).toHaveTextContent(/^נשמר$/);
      expect(btn.className).not.toContain("opacity-50");
      expect(screen.getByRole("status")).toHaveTextContent("נשמר");
    });

    it("before and while saving, the saved text is in no text and no name", () => {
      const { rerender } = render(<Button saved={false} savedText="נשמר">שמירה</Button>);
      expect(screen.getByRole("button", { name: "שמירה" })).toHaveTextContent(/^שמירה$/);
      expect(screen.getByRole("status")).toBeEmptyDOMElement();
      rerender(<Button loading loadingLabel="בשמירה…" saved savedText="נשמר">שמירה</Button>);
      expect(screen.getByRole("button", { name: "בשמירה…" })).toHaveTextContent(/^שמירה$/);
      expect(screen.getByRole("status")).toHaveTextContent("בשמירה…");
    });

    it("a button with no savedText gets no status line", () => {
      render(<Button>שמירה</Button>);
      expect(screen.queryByRole("status")).toBeNull();
    });
  });

  it("carries the press class, also through buttonLook for a link", () => {
    render(<Button>שמירה</Button>);
    expect(screen.getByRole("button").className.split(" ")).toContain("press");
    expect(buttonLook("outlined", "sm").split(" ")).toContain("press");
  });

  it("renders leading and trailing icon slots when not loading", () => {
    render(
      <Button
        leadingIcon={<span data-testid="lead">L</span>}
        trailingIcon={<span data-testid="trail">R</span>}
      >
        חיפוש
      </Button>,
    );
    expect(screen.getByTestId("lead")).toBeInTheDocument();
    expect(screen.getByTestId("trail")).toBeInTheDocument();
  });

  it("merges a custom className", () => {
    render(<Button className="my-custom">x</Button>);
    expect(screen.getByRole("button").className).toContain("my-custom");
  });
});

describe("ui/Button busy (MEH-4467)", () => {
  let setBusy;
  const send = vi.fn();
  function Row({ start = true }) {
    const [busy, set] = useState(false);
    setBusy = set;
    return (
      <form onSubmit={(e) => { e.preventDefault(); set(true); }}>
        <Button busy={busy} onClick={() => { send(); if (start) set(true); }}>שמירה</Button>
        <Button busy={busy} onClick={() => set(true)}>מחיקה</Button>
        <Button busy={busy} type="submit">שליחה</Button>
        <Button busy={busy} disabled>חסום</Button>
      </form>
    );
  }
  const spinning = () => screen.getAllByRole("button").map((b) => b.getAttribute("aria-busy") === "true");
  const off = () => screen.getAllByRole("button").map((b) => b.disabled);

  it("stops every button of the group and spins only the pressed one, until it ends", async () => {
    render(<Row />);
    expect(off()).toEqual([false, false, false, true]);
    fireEvent.click(screen.getByText("מחיקה"));
    expect(off()).toEqual([true, true, true, true]);
    expect(spinning()).toEqual([false, true, false, false]);
    act(() => setBusy(false));
    expect(off()).toEqual([false, false, false, true]);
    await act(() => new Promise((done) => { setTimeout(done, 5); }));
    // The next job was started by something else: nothing here was pressed.
    act(() => setBusy(true));
    expect(spinning()).toEqual([false, false, false, false]);
  });

  it("a second press while it works does not send again", () => {
    send.mockClear();
    render(<Row />);
    fireEvent.click(screen.getByText("שמירה"));
    fireEvent.click(screen.getByText("שמירה"));
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("a press that started nothing does not spin for a job someone else starts later", async () => {
    render(<Row start={false} />);
    fireEvent.click(screen.getByText("שמירה"));
    await act(() => new Promise((done) => { setTimeout(done, 5); }));
    act(() => setBusy(true));
    expect(off()).toEqual([true, true, true, true]);
    expect(spinning()).toEqual([false, false, false, false]);
  });

  it("two groups that work at once each keep their own spinner", () => {
    render(<><Row /><Row /></>);
    const [first, second] = screen.getAllByText("שמירה");
    fireEvent.click(first);
    fireEvent.click(second);
    expect(spinning()).toEqual([true, false, false, false, true, false, false, false]);
  });

  it("a submit button spins when the form is sent", () => {
    render(<Row />);
    fireEvent.click(screen.getByText("שליחה"));
    expect(spinning()).toEqual([false, false, true, false]);
  });
});
