// Where buttons sit (Sapir approved 29/12/2026): what stops something is red,
// a removed row can come back, and a long form is saved from where you stand.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { globSync, readFileSync } from "node:fs";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import he from "../messages/he.json";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));

import StatusPage from "@/components/StatusPage";
import SubmitCancelRow from "@/components/SubmitCancelRow";
import RemovedRow, { useRemovedRow } from "@/components/ui/RemovedRow";
import { useChanged } from "@/lib/use-changed";

const withIntl = (ui) => render(<NextIntlClientProvider locale="he" messages={he}>{ui}</NextIntlClientProvider>);
const button = (name) => screen.getByRole("button", { name });

describe("a status page's main button", () => {
  it.each([
    [true, "a stop is red"],
    [false, "anything else is green"],
  ])("danger %s: %s", (danger) => {
    withIntl(<StatusPage title="ביטול ההרשמה" primary={{ label: "לבטל", onClick: () => {}, danger }} />);
    expect(/\bbg-(error|danger|red)/.test(button("לבטל").className)).toBe(danger);
  });
});

describe("a row taken off an unsaved list", () => {
  function List({ start }) {
    const [rows, setRows] = useState(start);
    const removed = useRemovedRow(rows, setRows);
    return (
      <>
        <ul>{rows.map((row, i) => <li key={row.id}>{row.name}<button type="button" onClick={() => removed.remove(i)}>{`הסרה ${row.id}`}</button></li>)}</ul>
        <RemovedRow name={removed.gone?.name} row={removed.gone} onUndo={removed.putBack} />
      </>
    );
  }
  const rows = [{ id: "a", name: "קטן" }, { id: "b", name: "בינוני" }, { id: "c", name: "גדול" }];
  const ids = () => screen.queryAllByRole("listitem").map((li) => li.textContent[0]);

  it.each([
    ["one", [rows[0]], "a", ["ק"]],
    ["many, from the middle", rows, "b", ["ק", "ב", "ג"]],
  ])("%s: «ביטול» puts it back in its place", (_, start, id, after) => {
    withIntl(<List start={start} />);
    fireEvent.click(button(`הסרה ${id}`));
    expect(screen.queryByRole("button", { name: `הסרה ${id}` })).toBeNull();
    fireEvent.click(button(he.common.undo));
    expect(ids()).toEqual(after);
    expect(screen.queryByTestId("row-removed")).toBeNull();
  });

  it("a second row of the same name gives the keyboard «ביטול» again", () => {
    withIntl(<List start={[{ id: "a", name: "קטן" }, { id: "b", name: "קטן" }]} />);
    for (const id of ["a", "b"]) {
      button(`הסרה ${id}`).focus();
      fireEvent.click(button(`הסרה ${id}`));
      expect(document.activeElement).toBe(button(he.common.undo));
    }
  });

  it("an empty row leaves without a word", () => {
    withIntl(<List start={[{ id: "a", name: " " }]} />);
    fireEvent.click(button("הסרה a"));
    expect(screen.queryByTestId("row-removed")).toBeNull();
  });
});

describe("the save row of a long form", () => {
  /** @type {(entries: object[]) => void} */
  let see;
  let watched;
  const at = (isIntersecting, top) => act(() => see([{ isIntersecting, boundingClientRect: { top } }]));
  const draw = (changed) => {
    vi.stubGlobal("IntersectionObserver", class { constructor(cb, options) { see = cb; watched = options; } observe() {} disconnect() {} });
    withIntl(<SubmitCancelRow submitLabel="שמירה" cancelLabel="ביטול" onCancel={() => {}} changed={changed} />);
  };
  const row = () => screen.getByTestId("submit-row");
  afterEach(() => vi.unstubAllGlobals());

  it("nothing changed: it waits at the end of the form", () => {
    draw(false);
    at(false, 3000);
    expect(row().className).not.toContain("sticky");
    expect(button("ביטול").className).not.toMatch(/\bhidden\b/);
  });

  it("changed, its place is below the screen: it floats, with the save alone", () => {
    draw(true);
    at(false, 3000);
    expect(row().className).toContain("sticky");
    expect(row().dataset.bottomBar).toBe("");
    expect(button("ביטול").className).toMatch(/\bhidden\b/);
  });

  it("changed, its place is on the screen: «ביטול» is back", () => {
    draw(true);
    at(false, 3000);
    at(true, 600);
    expect(row().dataset.bottomBar).toBeUndefined();
    expect(button("ביטול").className).not.toMatch(/\bhidden\b/);
  });

  it("a jump from past the form's end to its top is a crossing too", () => {
    draw(true);
    // Above the screen counts as on it: else a jump over the screen is silent.
    expect(parseInt(watched.rootMargin, 10)).toBeGreaterThan(100000);
  });

  it("changed, the phone's keyboard opens: it steps out of its way, and comes back", () => {
    const screenArea = Object.assign(new EventTarget(), { scale: 1, height: window.innerHeight });
    vi.stubGlobal("visualViewport", screenArea);
    const resize = (height, scale = 1) => act(() => { Object.assign(screenArea, { height, scale }); screenArea.dispatchEvent(new Event("resize")); });
    draw(true);
    at(false, 3000);
    resize(window.innerHeight - 330);
    expect(row().className).not.toContain("sticky");
    expect(row().dataset.bottomBar).toBeUndefined();
    resize(window.innerHeight);
    expect(row().className).toContain("sticky");
    // A pinch-zoomed page shows less too, and has no keyboard.
    resize(window.innerHeight / 2, 2);
    expect(row().className).toContain("sticky");
  });
});

it("a form is changed only while it differs from how it opened", () => {
  function Form() {
    const [name, setName] = useState("לחם");
    return <><input aria-label="שם" value={name} onChange={(e) => setName(e.target.value)} /><output>{String(useChanged({ name }, { name: "לחם" }))}</output></>;
  }
  render(<Form />);
  const seen = () => screen.getByRole("status").textContent;
  expect(seen()).toBe("false");
  fireEvent.change(screen.getByLabelText("שם"), { target: { value: "חלה" } });
  expect(seen()).toBe("true");
  fireEvent.change(screen.getByLabelText("שם"), { target: { value: "לחם" } });
  expect(seen()).toBe("false");
});

it("a button that sends a form is red only where it deletes the account", () => {
  const red = globSync("{app,components}/**/*.{js,jsx}").filter((file) =>
    [...readFileSync(file, "utf8").matchAll(/<Button\b[^>]*/g)].some(([tag]) => tag.includes('variant="danger"') && tag.includes('type="submit"')));
  expect(red).toEqual(["components/AccountDeleteCard.jsx"]);
});
