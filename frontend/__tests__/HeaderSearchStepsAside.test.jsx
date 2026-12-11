import { describe, it, expect, afterEach } from "vitest";
import { render, screen, act } from "@testing-library/react";
import { useHeroSearchInView } from "@/lib/use-hero-search-in-view";

// Sapir 11/12: home showed two search boxes stacked on a phone (the header's
// search and the hero's field). The header icon steps aside while the hero
// field is on screen, and comes back once it scrolls away; off home it is
// always there.

let fire;
let observed;
const installIO = () => {
  global.IntersectionObserver = class {
    constructor(cb) { fire = (isIntersecting) => cb([{ isIntersecting }]); }
    observe(el) { observed = el; }
    disconnect() {}
  };
};
afterEach(() => { delete global.IntersectionObserver; observed = null; document.body.innerHTML = ""; });

function Probe({ home }) {
  const hidden = useHeroSearchInView(home);
  return <span data-testid="probe">{hidden ? "hidden" : "shown"}</span>;
}

describe("useHeroSearchInView", () => {
  it("on home: hidden at first, shown once the hero field leaves, hidden again when it returns", () => {
    installIO();
    const hero = document.createElement("form");
    hero.setAttribute("data-testid", "hero-search");
    document.body.appendChild(hero);
    render(<Probe home />);
    expect(screen.getByTestId("probe").textContent).toBe("hidden");
    expect(observed).toBe(hero);
    act(() => fire(false));
    expect(screen.getByTestId("probe").textContent).toBe("shown");
    act(() => fire(true));
    expect(screen.getByTestId("probe").textContent).toBe("hidden");
  });

  it("off home: always shown, and nothing is observed", () => {
    installIO();
    render(<Probe home={false} />);
    expect(screen.getByTestId("probe").textContent).toBe("shown");
    expect(observed).toBeFalsy();
  });
});
