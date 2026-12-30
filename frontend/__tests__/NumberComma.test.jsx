/**
 * MEH-4467: a comma in a number field is read, not dropped («12,50» was saved
 * as 1250). jsdom has no execCommand, so it is played here by its contract:
 * type the text at the caret and fire `input`. The real browser is in
 * e2e/flows/manual/dashboard-products.spec.ts.
 */
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import { readCommas } from "@/lib/number-comma";
import he from "@/messages/he.json";

const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
let selected = false;
let typedBefore = "";
let typedIn = null;

/** What the browser does with one insertion that nobody stopped. */
function insert(field, text) {
  typedBefore = selected ? text : typedBefore + text;
  selected = false;
  setValue.call(field, typedBefore);
  field.dispatchEvent(new InputEvent("input", { bubbles: true, data: text }));
}

function give(field, data) {
  typedIn = field;
  const event = new InputEvent("beforeinput", { bubbles: true, cancelable: true, data });
  field.dispatchEvent(event);
  // Chromium: a comma that reaches the field is dropped.
  if (!event.defaultPrevented) insert(field, data.replaceAll(",", ""));
}

beforeEach(() => {
  selected = false;
  typedBefore = "";
  document.execCommand = (_name, _ui, text) => {
    insert(typedIn, text);
    return true;
  };
  HTMLInputElement.prototype.select = function select() { selected = true; };
});
afterEach(() => {
  delete document.execCommand;
  delete HTMLInputElement.prototype.select;
});

function typeInto(text, props = {}) {
  render(<Input type="number" aria-label="price" {...props} />);
  const field = screen.getByLabelText("price");
  field.focus();
  for (const char of text) give(field, char);
  return field;
}

describe("a typed comma in a number field", () => {
  it.each([["12,50", "12.50"], ["12.50", "12.50"], ["1,250", "1250"], ["10,000", "10000"], ["19,9", "19.9"], ["45", "45"],
    ["1,234,567", "1234567"], ["12,345.50", "12345.50"], ["0,250", "0.250"], ["0,5", "0.5"]])(
    "%s is %s",
    (typed, value) => expect(typeInto(typed).value).toBe(value),
  );

  it("a map point has no thousands", () => {
    expect(typeInto("32,0853", { step: "any" }).value).toBe("32.0853");
    expect(readCommas("32,085", true)).toBe("32.085");
  });

  it("a number typed over a comma one is read by itself", () => {
    const field = typeInto("12,5");
    field.select();
    for (const char of "3.250") give(field, char);
    expect(field.value).toBe("3.250");
  });

  it("a point stays a point: 1.250 is not a thousand", () => {
    expect(typeInto("1.250").value).toBe("1.250");
  });

  it("the compact field reads it too, and the caller's ref still gets the field", () => {
    const ref = createRef();
    const field = typeInto("12,5", { size: "sm", inline: true, ref });
    expect(field.value).toBe("12.5");
    expect(ref.current).toBe(field);
  });
});

describe("Safari, which drops the comma before `beforeinput`", () => {
  /** One key there, as recorded on a real Safari 30/12/2026: the event's data is already "". */
  function press(field, char, init = {}) {
    typedIn = field;
    const key = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: char, ...init });
    field.dispatchEvent(key);
    if (!key.defaultPrevented) give(field, char.replace(",", ""));
  }

  it.each([["12,50", "12.50"], ["1,250", "1250"], ["1,234,567", "1234567"], ["0,5", "0.5"], ["45", "45"]])("%s is %s", (typed, value) => {
    const field = typeInto("");
    for (const char of typed) press(field, char);
    expect(field.value).toBe(value);
  });

  it("a shortcut with a comma types nothing", () => {
    const field = typeInto("12");
    press(field, ",", { metaKey: true });
    expect(field.value).toBe("12");
  });

  it.each([["12,50", "12.50"], ["1,250", "1250"]])("%s pasted is %s", (text, value) => {
    const field = typeInto("");
    typedIn = field;
    const paste = new Event("paste", { bubbles: true, cancelable: true });
    paste.clipboardData = { getData: () => text };
    field.dispatchEvent(paste);
    expect(paste.defaultPrevented).toBe(true);
    expect(field.value).toBe(value);
  });
});

describe("a pasted number", () => {
  it.each([["12,50", "12.50"], ["1,250.50", "1250.50"], [" 1,234,567 ", "1234567"], ["0,250", "0.250"], ["1,2,3", null], ["a,b", null]])(
    "%s reads as %s",
    (pasted, value) => expect(readCommas(pasted)).toBe(value),
  );
});

const intl = {
  wrapper: ({ children }) => (
    <NextIntlClientProvider locale="he" messages={he}>{children}</NextIntlClientProvider>
  ),
};

describe("a number the browser cannot read", () => {
  it.each([[true, 0], [false, 1]])("badInput %s: the form is sent %i times", (badInput, times) => {
    const onSubmit = vi.fn((e) => e.preventDefault());
    render(
      <form onSubmit={onSubmit} noValidate>
        <Input type="number" aria-label="price" />
        <Button type="submit">save</Button>
      </form>,
      intl,
    );
    const field = screen.getByLabelText("price");
    Object.defineProperty(field, "validity", { value: { badInput } });
    field.reportValidity = vi.fn();
    fireEvent.click(screen.getByRole("button"));
    expect(onSubmit).toHaveBeenCalledTimes(times);
    expect(field.reportValidity).toHaveBeenCalledTimes(1 - times);
  });

  it.each([
    ["primary", true, 0],
    ["primary", false, 1],
    ["outlined", true, 1], // «cancel» and «close» still work
  ])("a card with no form, %s button, badInput %s: pressed %i times", (variant, badInput, times) => {
    const onClick = vi.fn();
    render(
      <section>
        <Input type="number" aria-label="price" />
        <div>
          <Button variant={variant} onClick={onClick}>save</Button>
        </div>
      </section>,
      intl,
    );
    const field = screen.getByLabelText("price");
    Object.defineProperty(field, "validity", { value: { badInput } });
    field.reportValidity = vi.fn();
    fireEvent.click(screen.getByRole("button"));
    expect(onClick).toHaveBeenCalledTimes(times);
    expect(field.reportValidity).toHaveBeenCalledTimes(1 - times);
  });

  it("a number in another card does not hold this one", () => {
    const onClick = vi.fn();
    render(
      <div>
        <section><Input type="number" aria-label="price" /></section>
        <section>
          <Input aria-label="name" />
          <Button onClick={onClick}>save</Button>
        </section>
      </div>,
      intl,
    );
    Object.defineProperty(screen.getByLabelText("price"), "validity", { value: { badInput: true } });
    fireEvent.click(screen.getByRole("button"));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
