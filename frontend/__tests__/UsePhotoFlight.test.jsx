/**
 * lib/use-photo-flight.js: which card holds the shared name, and when.
 * Two elements with one name cancel the movement with no error, and a name
 * left behind on a kept page moves the photo on the way back.
 */
import { Activity } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Pressable from "@/components/ui/Pressable";
import { photoFlightName, photoLanding, usePhotoFlight } from "@/lib/use-photo-flight";

const ID = "b1";

/** @param {{ testId: string }} props */
function Card({ testId }) {
  const flight = usePhotoFlight(ID);
  return (
    <article data-testid={testId} data-name={flight.name ?? ""} onClickCapture={flight.onClickCapture}>
      <Pressable type="button">{`heart ${testId}`}</Pressable>
    </article>
  );
}

const nameOf = (/** @type {string} */ id) => screen.getByTestId(id).dataset.name;
const media = (/** @type {string} */ matching) =>
  vi.stubGlobal("matchMedia", (/** @type {string} */ query) => ({ matches: query === matching }));

afterEach(() => vi.unstubAllGlobals());

describe("usePhotoFlight", () => {
  it("a business shown twice: only the card tapped last holds the name", () => {
    render(<><Card testId="shelf" /><Card testId="grid" /></>);
    fireEvent.click(screen.getByTestId("shelf"));
    expect(nameOf("shelf")).toBe(photoFlightName(ID));
    fireEvent.click(screen.getByTestId("grid"));
    expect(nameOf("shelf")).toBe("");
    expect(nameOf("grid")).toBe(photoFlightName(ID));
  });

  it("a tap on the heart starts nothing", () => {
    render(<Card testId="card" />);
    fireEvent.click(screen.getByText("heart card"));
    expect(nameOf("card")).toBe("");
  });

  it("reduced motion: no name", () => {
    media("(prefers-reduced-motion: reduce)");
    render(<Card testId="card" />);
    fireEvent.click(screen.getByTestId("card"));
    expect(nameOf("card")).toBe("");
  });

  it("a list that was hidden comes back without the name", () => {
    const page = (/** @type {"visible" | "hidden"} */ mode) => <Activity mode={mode}><Card testId="card" /></Activity>;
    const { rerender } = render(page("visible"));
    fireEvent.click(screen.getByTestId("card"));
    expect(nameOf("card")).toBe(photoFlightName(ID));
    rerender(page("hidden"));
    rerender(page("visible"));
    expect(nameOf("card")).toBe("");
  });
});

describe("photoLanding", () => {
  it("a wide screen lands in the large cell, whether or not a card was tapped before the page was first built", async () => {
    vi.resetModules();
    media("(min-width: 768px)");
    const fresh = await import("@/lib/use-photo-flight");
    expect(fresh.photoLanding(ID)).toEqual({ box: "cell", src: null });
  });

  it("a phone lands in the whole gallery", () => {
    media("none");
    expect(photoLanding(ID).box).toBe("gallery");
  });
});
