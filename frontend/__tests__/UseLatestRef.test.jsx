import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { useEffect } from "react";
import { useLatestRef } from "@/lib/use-latest-ref";

// A CHILD effect reads the parent's ref, the way a listener bound once would.
// Child effects run before the parent's own effects, so a ref synced in a
// plain useEffect would still hold the previous value here; the layout-effect
// sync makes it current before any effect of the commit.
function Reader({ latest, seen }) {
  useEffect(() => {
    seen.push(latest.current);
  });
  return null;
}

function Probe({ value, seen }) {
  const ref = useLatestRef(value);
  return <Reader latest={ref} seen={seen} />;
}

describe("useLatestRef", () => {
  it("holds the first value on mount", () => {
    const seen = [];
    render(<Probe value="a" seen={seen} />);
    expect(seen).toEqual(["a"]);
  });

  it("is current before effects of a re-render run", () => {
    const seen = [];
    const { rerender } = render(<Probe value="a" seen={seen} />);
    rerender(<Probe value="b" seen={seen} />);
    rerender(<Probe value="c" seen={seen} />);
    expect(seen).toEqual(["a", "b", "c"]);
  });

  it("returns the same ref object across renders", () => {
    const refs = [];
    function Keep({ value }) {
      refs.push(useLatestRef(value));
      return null;
    }
    const { rerender } = render(<Keep value={1} />);
    rerender(<Keep value={2} />);
    expect(refs[0]).toBe(refs[1]);
    expect(refs[1].current).toBe(2);
  });
});
