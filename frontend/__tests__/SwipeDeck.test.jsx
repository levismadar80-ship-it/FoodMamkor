/**
 * The generic swipe (components/ui/SwipeDeck.jsx). A real finger is in
 * e2e/flows/107-swipe-deck.spec.ts; here is what a drag decides, and that a
 * button and a key do the same.
 */
import { describe, it, expect, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import SwipeDeck, { directionOf } from "@/components/ui/SwipeDeck";

const CARDS = ["לחם", "גבינה", "יין", "זיתים"].map((title, index) => ({ key: `k${index}`, title }));
const labels = {
  deck: "deck", pass: "pass", keep: "keep", undo: "undo",
  place: (place, of) => `${place}/${of}`,
  said: (direction, title) => `${direction}:${title}`,
};

function show(cards = CARDS) {
  const onSwipe = vi.fn();
  const onUndo = vi.fn();
  render(
    <SwipeDeck pileClass="h-80" cards={cards} labels={labels} onSwipe={onSwipe} onUndo={onUndo} done={<p>the end</p>}
      renderCard={(card) => <span role="link" tabIndex={0}>{card.title}</span>} />,
  );
  return { onSwipe, onUndo };
}
const press = (id) => fireEvent.click(screen.getByTestId(id));

describe("directionOf", () => {
  const drag = (x, speed = 0) => directionOf({ offset: { x }, velocity: { x: speed } });
  it("a long drag decides by its side", () => {
    expect(drag(100)).toBe("right");
    expect(drag(-100)).toBe("left");
  });
  it("a short one goes back, unless it was a flick the same way", () => {
    expect(drag(99)).toBeNull();
    expect(drag(-40, -600)).toBe("left");
    expect(drag(40, -600), "pulled back at the end").toBeNull();
    expect(drag(20, 900), "a twitch").toBeNull();
  });
});

describe("SwipeDeck", () => {
  it("a button says which card went where, and its place", () => {
    const { onSwipe } = show();
    press("swipe-keep");
    press("swipe-pass");
    expect(onSwipe.mock.calls).toEqual([[CARDS[0], "right", 1], [CARDS[1], "left", 2]]);
    expect(screen.getByTestId("swipe-place")).toHaveTextContent("3/4");
    expect(screen.getByRole("group", { name: "3/4: יין" })).toBeInTheDocument();
    expect(screen.getByText("left:גבינה. יין"), "where it went, and what is next").toHaveAttribute("aria-live", "polite");
  });

  it("a card that was not kept is not said to be kept", () => {
    const { onSwipe } = show();
    onSwipe.mockReturnValue(false);
    press("swipe-keep");
    expect(screen.queryByText(/right:/)).toBeNull();
  });

  it("a key held down swipes one card, and focus on a card's link stays in the deck when the card leaves", () => {
    const { onSwipe } = show();
    const link = within(screen.getByTestId("swipe-card")).getByRole("link");
    act(() => link.focus());
    fireEvent.keyDown(link, { key: "ArrowRight" });
    expect(screen.getByTestId("swipe-deck")).toHaveFocus();
    for (let held = 0; held < 3; held += 1) fireEvent.keyDown(screen.getByTestId("swipe-deck"), { key: "ArrowRight", repeat: true });
    expect(onSwipe).toHaveBeenCalledOnce();
  });

  it("undo brings the last card back and says what had been done with it", () => {
    const { onUndo } = show();
    expect(screen.getByTestId("swipe-undo")).toBeDisabled();
    press("swipe-keep");
    press("swipe-undo");
    expect(onUndo).toHaveBeenCalledExactlyOnceWith(CARDS[0], "right");
    expect(screen.getByTestId("swipe-place")).toHaveTextContent("1/4");
    expect(screen.getByTestId("swipe-undo")).toBeDisabled();
  });

  it("arrows swipe, but not while something else on the page is in use", () => {
    const { onSwipe } = show();
    fireEvent.keyDown(document.body, { key: "ArrowRight" });
    fireEvent.keyDown(document.body, { key: "ArrowLeft", altKey: true }); // the browser's Back
    const field = document.body.appendChild(document.createElement("input"));
    fireEvent.keyDown(field, { key: "ArrowLeft" });
    field.remove();
    expect(onSwipe.mock.calls.map(([card, direction]) => [card.key, direction])).toEqual([["k0", "right"]]);
  });

  it("only the top card can be reached", () => {
    show();
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByText("גבינה").closest("[inert]")).not.toBeNull();
  });

  it("one card, and then the end, which takes the focus and can be undone", () => {
    show(CARDS.slice(0, 1));
    act(() => screen.getByTestId("swipe-pass").focus());
    press("swipe-pass");
    expect(screen.getByText("the end")).toBeInTheDocument();
    expect(screen.getByTestId("swipe-done")).toHaveFocus();
    expect(screen.getByTestId("swipe-keep")).toBeDisabled();
    expect(screen.queryByTestId("swipe-place")).toBeNull();
    press("swipe-undo");
    expect(screen.queryByText("the end")).toBeNull();
  });
});
