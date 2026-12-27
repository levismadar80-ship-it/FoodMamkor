import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import Input from "@/components/ui/Input";
import Textarea from "@/components/ui/Textarea";
import { AutofillScope } from "@/components/ui/autofill-scope";

// ui/Input is a labelled field primitive with helper/error slots (MEH-602).
describe("ui/Input", () => {
  it("renders a labelled input wired via htmlFor/id", () => {
    render(<Input label="מייל" />);
    const input = screen.getByLabelText("מייל");
    expect(input).toBeInTheDocument();
    expect(input.tagName).toBe("INPUT");
  });

  it("defaults to type=text and forwards an explicit type", () => {
    const { rerender } = render(<Input label="a" />);
    expect(screen.getByLabelText("a")).toHaveAttribute("type", "text");
    rerender(<Input label="a" type="email" />);
    expect(screen.getByLabelText("a")).toHaveAttribute("type", "email");
  });

  // MEH-4467: in a Hebrew field an address drew with its slashes on the wrong side.
  it("a web address is typed left to right, unless the caller says otherwise", () => {
    const { rerender } = render(<Input label="a" type="url" />);
    expect(screen.getByLabelText("a")).toHaveAttribute("dir", "ltr");
    rerender(<Input label="a" type="url" dir="rtl" />);
    expect(screen.getByLabelText("a")).toHaveAttribute("dir", "rtl");
    rerender(<Input label="a" />);
    expect(screen.getByLabelText("a")).not.toHaveAttribute("dir");
  });

  it("renders helper text linked via aria-describedby", () => {
    render(<Input label="שם" helperText="לא נשתף עם אף אחד" />);
    const input = screen.getByLabelText("שם");
    const descId = input.getAttribute("aria-describedby");
    expect(descId).toBeTruthy();
    expect(document.getElementById(descId)).toHaveTextContent(
      "לא נשתף עם אף אחד",
    );
    expect(input).not.toHaveAttribute("aria-invalid");
  });

  it("error supersedes helperText and sets aria-invalid", () => {
    render(<Input label="שם" helperText="עזרה" error="שדה חובה" />);
    const input = screen.getByLabelText("שם");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("שדה חובה")).toBeInTheDocument();
    expect(screen.queryByText("עזרה")).not.toBeInTheDocument();
  });

  it("applies the error border when invalid", () => {
    render(<Input label="x" error="bad" />);
    expect(screen.getByLabelText("x").className).toContain("border-error");
  });

  it("disables the field and applies disabled styling", () => {
    render(<Input label="x" disabled />);
    const input = screen.getByLabelText("x");
    expect(input).toBeDisabled();
    expect(input.className).toContain("cursor-not-allowed");
  });

  it("renders without a label or message gracefully", () => {
    render(<Input placeholder="חיפוש" />);
    const input = screen.getByPlaceholderText("חיפוש");
    expect(input).not.toHaveAttribute("aria-describedby");
  });

  it("honours an explicit id over the generated one", () => {
    render(<Input id="email-field" label="מייל" />);
    expect(screen.getByLabelText("מייל")).toHaveAttribute("id", "email-field");
  });

  // MEH-1128 D1 regression lock: the default rendering path (no startAdornment,
  // no success) must stay byte-identical across primitive extensions — 56+
  // live fields render through it. These snapshots were captured BEFORE the
  // D1 extension landed; a failure here means the default path changed.
  it("default-path markup is unchanged (D1 lock — labelled + helper)", () => {
    const { container } = render(
      <Input id="snap-default" label="שם" helperText="עזרה" placeholder="p" />,
    );
    expect(container.innerHTML).toMatchSnapshot();
  });

  it("default-path markup is unchanged (D1 lock — bare + error + disabled)", () => {
    const { container } = render(
      <>
        <Input id="snap-bare" placeholder="חיפוש" />
        <Input id="snap-error" label="שגוי" error="שדה חובה" />
        <Input id="snap-disabled" label="מושבת" disabled />
      </>,
    );
    expect(container.innerHTML).toMatchSnapshot();
  });

  // MEH-1128 D1 — startAdornment slot
  it("renders the startAdornment decoratively; ltr input clears via pe- (MEH-992 ₪ parity)", () => {
    const { container } = render(
      <Input label="מחיר" startAdornment="₪" dir="ltr" />,
    );
    const input = screen.getByLabelText("מחיר");
    expect(input.className).toContain("pe-10");
    expect(input.className).not.toContain("px-3");
    const adornment = container.querySelector('[aria-hidden="true"]');
    expect(adornment).toHaveTextContent("₪");
    expect(adornment.className).toContain("pointer-events-none");
    expect(adornment.className).toContain("start-3");
  });

  it("rtl/default input clears the adornment via ps-", () => {
    render(<Input label="יישוב" startAdornment="📍" />);
    const input = screen.getByLabelText("יישוב");
    expect(input.className).toContain("ps-10");
    expect(input.className).not.toContain("px-3");
  });

  it.each([["md", {}], ["sm", { size: "sm" }], ["inline xs", { size: "xs", inline: true, label: undefined, "aria-label": "מחיר" }]])(
    "a unit is drawn in the field and read out with it (%s)", (_, props) => {
      render(<Input label="מחיר" startAdornment="₪" aria-describedby="help" {...props} />);
      const input = screen.getByLabelText("מחיר");
      const ids = input.getAttribute("aria-describedby").split(" ");
      expect(ids).toContain("help");
      expect(document.getElementById(ids.at(-1))).toHaveTextContent("₪");
      expect(input.className).toMatch(/\bps-(7|10)\b/);
    });

  it("an icon stays decoration: no description", () => {
    render(<Input label="טלפון" startAdornment={<svg />} />);
    expect(screen.getByLabelText("טלפון")).not.toHaveAttribute("aria-describedby");
  });

  it("keeps px-3 and renders no adornment wrapper without startAdornment", () => {
    const { container } = render(<Input label="רגיל" />);
    expect(screen.getByLabelText("רגיל").className).toContain("px-3");
    expect(container.querySelector(".relative")).toBeNull();
  });

  // MEH-1128 D1 — success state (primary family per ADR-019 / DESIGN.md)
  it("applies the primary border + renders successText with a check", () => {
    const { container } = render(
      <Input label="שם" success successText="נראה טוב" helperText="עזרה" />,
    );
    const input = screen.getByLabelText("שם");
    expect(input.className).toContain("border-primary");
    expect(input.className).not.toContain("border-control");
    expect(input).not.toHaveAttribute("aria-invalid");
    expect(screen.getByText("נראה טוב")).toBeInTheDocument();
    expect(screen.queryByText("עזרה")).not.toBeInTheDocument();
    expect(container.querySelector("svg")).toBeInTheDocument();
  });

  it("success without successText tints the border and keeps helperText", () => {
    render(<Input label="שם" success helperText="עזרה" />);
    expect(screen.getByLabelText("שם").className).toContain("border-primary");
    expect(screen.getByText("עזרה")).toBeInTheDocument();
  });

  it("error wins over success", () => {
    render(<Input label="שם" success successText="נראה טוב" error="שדה חובה" />);
    const input = screen.getByLabelText("שם");
    expect(input.className).toContain("border-error");
    expect(input.className).not.toContain("border-primary");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("שדה חובה")).toBeInTheDocument();
    expect(screen.queryByText("נראה טוב")).not.toBeInTheDocument();
  });

  // MEH-3145: a caller that renders its own error text marks the field only.
  it("invalid marks the field red with aria-invalid and renders no message, md and sm", () => {
    const { rerender, container } = render(<Input label="טלפון" invalid aria-describedby="own-error" />);
    for (const size of ["md", "sm"]) {
      rerender(<Input label="טלפון" size={size} invalid aria-describedby="own-error" />);
      const input = screen.getByLabelText("טלפון");
      expect(input.className).toContain("border-error");
      expect(input).toHaveAttribute("aria-invalid", "true");
      expect(input).toHaveAttribute("aria-describedby", "own-error");
      expect(input).not.toHaveAttribute("invalid");
      expect(container.querySelector(".text-error")).toBeNull();
    }
  });

  // MEH-3146: a caller that focuses the field (LocationsEditor) needs the node.
  it("ref reaches the native input, md and inline", () => {
    for (const props of [{ label: "תווית" }, { inline: true, size: "sm", "aria-label": "תווית" }]) {
      const ref = { current: null };
      const { unmount } = render(<Input ref={ref} {...props} />);
      expect(ref.current).toBe(screen.getByLabelText("תווית"));
      unmount();
    }
  });
  // AutofillScope (MEH-4467): inside it, a field holding someone else's details
  // sends the standard HTML hint to the native element. Browser UI is separate.
  describe("AutofillScope", () => {
    const tokenOf = (label) => screen.getByLabelText(label).getAttribute("autocomplete");

    it("inside a scope every size branch gets the standard off hint", () => {
      render(
        <AutofillScope>
          <Input label="md" type="email" />
          <Input label="sm" type="tel" size="sm" />
          <Input label="inl" type="tel" inline />
          <Textarea label="ta" />
        </AutofillScope>,
      );
      for (const label of ["md", "sm", "inl", "ta"]) expect(tokenOf(label)).toBe("off");
    });

    it("outside a scope no autocomplete attribute is rendered", () => {
      render(
        <>
          <Input label="a" type="email" />
          <Textarea label="ta" />
        </>,
      );
      expect(screen.getByLabelText("a")).not.toHaveAttribute("autocomplete");
      expect(screen.getByLabelText("ta")).not.toHaveAttribute("autocomplete");
    });

    it("a caller's own autoComplete wins inside a scope", () => {
      render(
        <AutofillScope>
          <Input label="a" type="email" autoComplete="email" />
        </AutofillScope>,
      );
      expect(tokenOf("a")).toBe("email");
    });

    it("a password field keeps no token, so password managers still work", () => {
      render(
        <AutofillScope>
          <Input label="pw" type="password" />
        </AutofillScope>,
      );
      expect(screen.getByLabelText("pw")).not.toHaveAttribute("autocomplete");
    });

    it("others={false} opens a nested scope that is the person's own again", () => {
      render(
        <AutofillScope>
          <AutofillScope others={false}>
            <Input label="mine" type="email" />
          </AutofillScope>
        </AutofillScope>,
      );
      expect(screen.getByLabelText("mine")).not.toHaveAttribute("autocomplete");
    });
  });

  // Vercel web interface guidelines (15/12/2026 audit): an email field has
  // no spellcheck or autocapitalise, md and compact; no autofill token is
  // added (the field may hold someone else's address); a caller's own
  // value still wins.
  it("email fields default spellcheck and autocapitalize off, no autofill token", () => {
    for (const size of ["md", "sm"]) {
      const { unmount } = render(
        <>
          <Input type="email" label="מייל" size={size} />
          <Input type="tel" label="טלפון" size={size} />
          <Input type="email" label="מייל עסק" size={size} spellCheck />
          <Input type="text" label="שם" size={size} />
        </>
      );
      const email = screen.getByLabelText("מייל");
      expect(email).toHaveAttribute("spellcheck", "false");
      expect(email).toHaveAttribute("autocapitalize", "none");
      expect(email).not.toHaveAttribute("autocomplete");
      expect(screen.getByLabelText("טלפון")).not.toHaveAttribute("autocomplete");
      expect(screen.getByLabelText("מייל עסק")).toHaveAttribute("spellcheck", "true");
      expect(screen.getByLabelText("שם")).not.toHaveAttribute("spellcheck");
      unmount();
    }
  });
});
