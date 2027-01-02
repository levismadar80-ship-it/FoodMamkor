/**
 * Refs MEH-4821 (Sapir 01/01/2027): a long text box shows its count near the
 * limit. Far from it: nothing. From 90%: «450/500», read aloud after a pause.
 */
import { useState } from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import Textarea from "@/components/ui/Textarea";
import { serverTextLimit } from "@/lib/server-text-limit";

function Box({ start = "", ...props }) {
  const [text, setText] = useState(start);
  return (
    <NextIntlClientProvider locale="he" messages={he}>
      <Textarea aria-label="הערה" value={text} onChange={(e) => setText(e.target.value)} {...props} />
    </NextIntlClientProvider>
  );
}
const box = () => screen.getByRole("textbox");
const shown = () => screen.queryByText(/./, { selector: '[data-testid="text-count"] bdi' })?.textContent;
const type = (n) => fireEvent.change(box(), { target: { value: "א".repeat(n) } });

afterEach(() => vi.useRealTimers());

describe("Textarea count", () => {
  it.each([["with its frame", {}], ["inline", { inline: true }]])("%s: appears from 90%%, and the box keeps the focus", (_n, props) => {
    render(<Box maxLength={500} {...props} />);
    const before = box();
    before.focus();
    type(449);
    expect(shown()).toBeUndefined();
    type(450);
    expect(shown()).toBe("450/500");
    expect(box()).toBe(before);
    expect(box()).toHaveFocus();
    type(10);
    expect(shown()).toBeUndefined();
  });

  it("counts an emoji as the server does under serverTextLimit", () => {
    render(<Box {...serverTextLimit(10)} start={"🍞".repeat(9)} />);
    expect(shown()).toBe("9/10");
  });

  it("is read aloud only after a pause", () => {
    vi.useFakeTimers();
    render(<Box maxLength={500} start={"א".repeat(450)} />);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByRole("status")).toHaveTextContent("450 מתוך 500 תווים");
  });

  it("no limit, or a count of the form's own: nothing", () => {
    const { unmount } = render(<Box start={"א".repeat(900)} />);
    expect(shown()).toBeUndefined();
    unmount();
    render(<Box start={"א".repeat(500)} maxLength={500} counter={false} />);
    expect(shown()).toBeUndefined();
  });
});
