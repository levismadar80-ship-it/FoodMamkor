// The tabs keyboard (hooks/useTabsKeyboard.js) follows the side the eye sees:
// in Hebrew the left arrow is the next tab, on the English site the right one.
import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import useTabsKeyboard from "@/hooks/useTabsKeyboard";

const TABS = ["a", "b", "c"];

/** @param {{ dir?: string, onTab?: boolean }} props onTab: the handler sits on each tab, as in OrdersBoard */
function Row({ dir, onTab = false }) {
  const [value, setValue] = useState("a");
  const onKeyDown = useTabsKeyboard(setValue);
  return (
    <div dir={dir}>
      {/* eslint-disable-next-line jsx-a11y/interactive-supports-focus -- APG tabs: each tab is its own tab stop */}
      <div role="tablist" onKeyDown={onTab ? undefined : onKeyDown}>
        {TABS.map((tab) => (
          <button key={tab} type="button" role="tab" data-tab-value={tab} aria-selected={value === tab}
            tabIndex={value === tab ? 0 : -1} onKeyDown={onTab ? onKeyDown : undefined}>
            {tab}
          </button>
        ))}
      </div>
    </div>
  );
}

const press = (key) => fireEvent.keyDown(document.querySelector('[aria-selected="true"]'), { key });
const selected = () => screen.getByRole("tab", { selected: true });

describe.each([[false], [true]])("useTabsKeyboard, handler on each tab: %s", (onTab) => {
  it.each([
    ["rtl", "ArrowLeft", "b"],
    ["rtl", "ArrowRight", "c"],
    [undefined, "ArrowLeft", "b"],
    ["ltr", "ArrowRight", "b"],
    ["ltr", "ArrowLeft", "c"],
    ["ltr", "End", "c"],
  ])("dir=%s, %s → %s, selected and focused", (dir, key, to) => {
    render(<Row dir={dir} onTab={onTab} />);
    press(key);
    expect(selected()).toHaveTextContent(to);
    expect(selected()).toHaveFocus();
  });
});
