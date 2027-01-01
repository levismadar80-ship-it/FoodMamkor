/**
 * MEH-4467 (Sapir 30/12): a link shown on screen is copied by the icon at its
 * end. The word is the button's name only, the link itself its description.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const copyMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/clipboard", () => ({ copyText: copyMock }));

import CopyLine from "@/components/ui/CopyLine";

const URL_ = "https://mehamakor.co.il/x/abc";
const LABELS = { copy: "copy-word", copied: "copied-word", copyFailed: "failed-line" };
const show = (props = {}) => render(
  <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
    <CopyLine value={URL_} testId="demo" labels={LABELS} {...props} />
  </NextIntlClientProvider>,
);

beforeEach(() => copyMock.mockReset());

describe("CopyLine", () => {
  it("the button shows only the icon, and is named by the word and the link", () => {
    show();
    const button = screen.getByRole("button", { name: "copy-word" });
    expect(within(button).getByText("copy-word")).toHaveClass("sr-only");
    expect(button).toHaveAccessibleDescription(URL_);
  });

  it("the link is whole, in pieces that start at a slash", () => {
    show();
    const line = screen.getByTestId("demo-url");
    expect(line).toHaveTextContent(URL_, { normalizeWhitespace: false });
    expect(line.innerHTML.split("<wbr>")).toHaveLength(3);
  });

  it("the link is kept out of Clarity's recordings", () => {
    show();
    expect(screen.getByTestId("demo-url").dataset.clarityMask).toBe("true");
  });

  it("a copy turns the icon into a check and calls onCopied", async () => {
    copyMock.mockResolvedValue(true);
    const onCopied = vi.fn();
    show({ onCopied });
    fireEvent.click(screen.getByTestId("demo-copy"));
    await waitFor(() => expect(onCopied).toHaveBeenCalledTimes(1));
    expect(copyMock).toHaveBeenCalledWith(URL_);
    expect(screen.getByRole("button", { name: "copied-word" })).toBeTruthy();
  });

  it("a failed copy says so, and does not call onCopied", async () => {
    copyMock.mockResolvedValue(false);
    const onCopied = vi.fn();
    show({ onCopied });
    fireEvent.click(screen.getByTestId("demo-copy"));
    expect((await screen.findByTestId("demo-copy-failed")).textContent).toBe("failed-line");
    expect(onCopied).not.toHaveBeenCalled();
  });
});
