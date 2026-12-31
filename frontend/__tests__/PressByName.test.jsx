/**
 * Module:   PressByName.test
 * Purpose:  The check that fails a test which presses a control no person could
 *           press by name: what it refuses, what it leaves alone, and that it is
 *           on for the whole suite.
 * Related:  __tests__/helpers/press-by-name.js, __tests__/setup.js
 * History:  Refs MEH-4467 (creation, 31/12/2026)
 */
import fs from "node:fs";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import Pressable from "@/components/ui/Pressable";
import { press, whyNotPressable } from "./helpers/press-by-name";

/** What the check says about pressing the part marked data-press. */
function pressing(html) {
  const { container } = render(<div dangerouslySetInnerHTML={{ __html: html }} />);
  // eslint-disable-next-line testing-library/no-container -- the nameless and the hidden are what no query finds
  return whyNotPressable(container.querySelector("[data-press]"));
}

describe("a press the check refuses", () => {
  it.each([
    ["an icon button with no name", '<button><svg data-press aria-hidden="true"></svg></button>', "has no name"],
    ["a field with no label", '<input type="checkbox" data-press>', "has no name"],
    ["a button inside a closed part", '<div hidden><button data-press>שליחה</button></div>', "hidden"],
    ["a button in a part she has not opened, by its name", '<details data-testid="more"><summary>עוד</summary><button data-press>שליחה</button></details>', 'inside <details data-testid="more">'],
    ["a button hidden from a screen reader", '<div aria-hidden="true"><button data-press>שליחה</button></div>', "hidden"],
  ])("%s", (_, html, why) => {
    expect(pressing(html)).toContain(why);
  });
});

describe("a press it leaves alone", () => {
  it.each([
    ["a button with words", "<button><span data-press>שליחה</span></button>"],
    ["an icon button with aria-label", '<button data-press aria-label="סגירה"><svg></svg></button>'],
    ["a field inside its label", '<label>אני מאשרת <input type="checkbox" data-press></label>'],
    ["a disabled button", "<button disabled data-press>שליחה</button>"],
    ["the backdrop of a window", "<div data-press></div>"],
    ["the download link that the site's button presses", '<a href="blob:x" download="a.ics" data-press></a>'],
    ["a row's arrow, for the mouse alone", '<button aria-hidden="true" tabindex="-1" data-press></button>'],
    ["the hidden file field that the site's button opens", '<input type="file" hidden data-press>'],
  ])("%s", (_, html) => {
    expect(pressing(html)).toBeNull();
  });
});

describe("press()", () => {
  function Fold({ onSend, broken = false }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        <Pressable aria-controls="more" onClick={() => setOpen(!broken)}>עוד</Pressable>
        <div id="more" hidden={!open}><Pressable data-testid="send" onClick={onSend}>שליחה</Pressable></div>
      </>
    );
  }

  it("opens the part with the page's own button, then presses", () => {
    const onSend = vi.fn();
    render(<Fold onSend={onSend} />);
    press(screen.getByTestId("send"));
    expect(onSend).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "שליחה" })).toBeVisible();
  });

  it("fails when that button opens nothing, or when there is none", () => {
    const { unmount } = render(<Fold onSend={vi.fn()} broken />);
    expect(() => press(screen.getByTestId("send"))).toThrow("did not open");
    unmount();
    render(<div hidden><Pressable data-testid="send">שליחה</Pressable></div>);
    expect(() => press(screen.getByTestId("send"))).toThrow("Nothing on the page opens");
  });
});

it("is on for every test file", () => {
  expect(fs.readFileSync(path.resolve(__dirname, "setup.js"), "utf8")).toMatch(/^installPressByName\(\);$/m);
});
