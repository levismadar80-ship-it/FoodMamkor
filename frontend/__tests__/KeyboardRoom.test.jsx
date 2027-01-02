// MEH-4467: on a real Galaxy S25 the keyboard covered the order's send button,
// and the assistant's X stood above the screen. A window now stands in what the
// keyboard leaves in sight. jsdom has no keyboard, so its viewport is given.
import fs from "node:fs";
import path from "node:path";

import { act, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import he from "@/messages/he.json";
import { useKeyboardRoom } from "@/lib/use-visual-viewport-box";

/** @type {EventTarget & Record<string, number>} */
let viewport;
const set = (next) => act(() => { Object.assign(viewport, next); viewport.dispatchEvent(new Event("resize")); });
const Panel = () => <div data-testid="panel" style={useKeyboardRoom(true)?.panel} />;

beforeEach(() => {
  viewport = Object.assign(new EventTarget(), { height: 645, width: 360, offsetTop: 0, offsetLeft: 0, scale: 1 });
  vi.stubGlobal("visualViewport", viewport);
  vi.stubGlobal("innerHeight", 645);
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("a window while the phone's keyboard is open", () => {
  it("fills what is left in sight, and goes back when the keyboard closes", () => {
    render(<Dialog open onClose={() => {}} label="x" mobileSheet><input /></Dialog>);
    const backdrop = screen.getByRole("presentation");
    const { style } = backdrop;
    expect(style.paddingBottom).toBe("");
    set({ height: 352, offsetTop: 100 });
    expect([style.paddingTop, style.paddingBottom]).toEqual(["100px", "193px"]);
    set({ height: 645, offsetTop: 0 });
    expect([style.paddingTop, style.paddingBottom]).toEqual(["", ""]);
  });

  it("brings the field being typed in back into sight, and leaves the others", () => {
    render(<Dialog open onClose={() => {}} label="x"><input data-testid="a" /><input data-testid="b" /></Dialog>);
    const [a, b] = ["a", "b"].map((id) => Object.assign(screen.getByTestId(id), { scrollIntoView: vi.fn() }));
    b.focus();
    set({ height: 352 });
    expect(b.scrollIntoView).toHaveBeenCalledTimes(1);
    set({ offsetTop: 40 }); // the page only moved
    expect(b.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(a.scrollIntoView).not.toHaveBeenCalled();
    act(() => a.focus()); // «Next» on the open keyboard
    expect(a.scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it("leaves a button where the finger found it", () => {
    render(<NextIntlClientProvider locale="he" messages={he}><Dialog open onClose={() => {}} label="x"><Button>שליחה</Button></Dialog></NextIntlClientProvider>);
    const button = Object.assign(screen.getByRole("button"), { scrollIntoView: vi.fn() });
    set({ height: 352 });
    act(() => button.focus());
    expect(button.scrollIntoView).not.toHaveBeenCalled();
  });

  it("puts a panel of the bottom edge on top of the keyboard", () => {
    render(<Panel />);
    set({ height: 352, offsetTop: 0 });
    const { bottom, maxHeight } = screen.getByTestId("panel").style;
    expect(maxHeight).toBe("352px");
    expect(bottom).toBe("calc(100% - 352px)");
  });

  it.each([
    ["a toolbar that folds", { height: 589 }],
    ["a page zoomed by two fingers", { height: 322, width: 180, scale: 2, offsetTop: 80 }],
  ])("does nothing for %s", (_name, next) => {
    render(<Panel />);
    set(next);
    expect(screen.getByTestId("panel").style.bottom).toBe("");
  });
});

// A new window drawn by hand gets the same room, or says why it needs none.
describe("every full-screen window", () => {
  const NOTHING_TO_TYPE = {
    "components/AccountSheet.jsx": "links",
    "components/FilterSheet.jsx": "choices",
    "components/Lightbox.jsx": "photos",
    "components/VideoChip.jsx": "a video",
    "components/public/ProductSheet.jsx": "choices",
    "components/ui/Popover.jsx": "a short explanation",
    "app/[locale]/producer/[id]/components/ProducerHeader.jsx": "choices",
    "components/HeaderSearchSheet.jsx": "its one field is the top row",
    "components/auth/SignInAgain.jsx": "one long page that scrolls",
    "components/MiniMap.jsx": "a map, with its own box",
  };
  const files = ["components", "app"].flatMap((dir) => fs.readdirSync(dir, { recursive: true, encoding: "utf8" }).map((f) => path.posix.join(dir, f)))
    .filter((f) => /\.jsx?$/.test(f) && fs.readFileSync(f, "utf8").split("\n").some((line) => !/^(\/\/|\*)/.test(line.trim()) && line.includes("fixed inset-0 ")));

  it("finds the windows", () => expect(files).toContain("components/ui/Dialog.jsx"));
  it.each(files.filter((f) => !(f in NOTHING_TO_TYPE)))("%s makes room for the keyboard", (file) => {
    expect(fs.readFileSync(file, "utf8")).toContain("useKeyboardRoom(");
  });
  it("lists no window that is gone", () => expect(files).toEqual(expect.arrayContaining(Object.keys(NOTHING_TO_TYPE))));
});
