/**
 * Module:   PhotoField.test
 * Purpose:  The one photo control: which words each state shows, that the
 *           preview is announced, and that the keyboard sees a ring.
 * History:  MEH-4821 (creation)
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";
import PhotoField from "@/components/PhotoField";

const words = { add: "add", replace: "replace", busy: "busy", remove: "remove" };
const show = (props) => render(
  <NextIntlClientProvider locale="he" messages={he}>
    <PhotoField alt="the photo" words={words} onPick={() => {}} onRemove={() => {}} data-testid="pick" {...props} />
  </NextIntlClientProvider>,
);

describe("PhotoField", () => {
  it("no photo: only the add button", () => {
    show({});
    expect(screen.getByText("add")).toBeInTheDocument();
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("a photo: preview with a name, replace and remove", () => {
    const onRemove = vi.fn();
    show({ url: "/a.png", onRemove });
    expect(screen.getByRole("img", { name: "the photo" })).toBeInTheDocument();
    expect(screen.getByText("replace")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "remove" }));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });
  it("uploading: says so, holds the input, hides remove", () => {
    show({ url: "/a.png", busy: true });
    expect(screen.getByText("busy")).toHaveAttribute("aria-live", "polite");
    expect(screen.getByTestId("pick")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "remove" })).toBeNull();
  });
  it("the input stays in the tab order, and its button shows the ring", () => {
    show({ accept: "image/png" });
    const input = screen.getByTestId("pick");
    expect(input).toHaveClass("sr-only");
    expect(input).toHaveAttribute("accept", "image/png");
    expect(input.closest("label").className).toContain("focus-within:ring-2");
  });
  it("a file dropped on the frame is picked, and not while another uploads", () => {
    const onPick = vi.fn();
    const files = [new File(["x"], "a.png", { type: "image/png" })];
    const { rerender } = show({ onPick });
    const frame = () => screen.getByTestId("pick").closest("label");
    fireEvent.drop(frame(), { dataTransfer: { files } });
    expect(onPick).toHaveBeenCalledWith({ target: { files, value: "" } });
    rerender(
      <NextIntlClientProvider locale="he" messages={he}>
        <PhotoField alt="the photo" words={words} onPick={onPick} busy data-testid="pick" />
      </NextIntlClientProvider>,
    );
    fireEvent.drop(frame(), { dataTransfer: { files } });
    expect(onPick).toHaveBeenCalledTimes(1);
  });
  it.each(["cover", "tile", "row", "round"])("%s: every state keeps its words on a label of the input", (shape) => {
    for (const [url, word] of [[null, "add"], ["/a.png", "replace"]]) {
      const { unmount } = show({ shape, url });
      expect(screen.getByLabelText(new RegExp(word))).toBe(screen.getByTestId("pick"));
      unmount();
    }
  });
});
