import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";

// MEH-4380: the site logo follows the site language. /he shows the seeds +
// «מהמקור» in Rubik (MEH-3080, 15/12; it was the logo.png images before);
// /en shows the seeds + «Mehamakor».
import LogoLockup from "@/components/brand/LogoLockup";

describe("LogoLockup follows the locale (MEH-4380)", () => {
  it("he: seed mark + «מהמקור» in Rubik, no lockup image, no Latin word, same box", () => {
    const { container } = render(<LogoLockup locale="he" width={111} height={42} />);
    expect(container.querySelectorAll("img")).toHaveLength(0);
    const lockup = container.querySelector('[data-logo-locale="he"]');
    expect(lockup?.getAttribute("dir")).toBe("rtl");
    expect(lockup?.textContent).toBe("מהמקור");
    // Mark first in reading order (the start, right side in RTL), the word
    // last; one mark per theme, so dark mode gets the on-dark seeds.
    const kids = [...(lockup?.children ?? [])];
    expect(kids.map((el) => el.tagName.toLowerCase())).toEqual(["svg", "svg", "span"]);
    expect(kids.slice(0, 2).map((el) => [el.getAttribute("data-seed-mark"), el.getAttribute("class")])).toEqual([
      ["light", expect.stringContaining("theme-light-only")],
      ["dark", expect.stringContaining("theme-dark-only")],
    ]);
    // The word is set in the site's type, not the headline serif.
    const word = lockup?.lastElementChild;
    expect(word?.getAttribute("style")).toContain("var(--font-ui)");
    expect(word?.className).toContain("font-extrabold");
    // The box the 111×42 image held, so the header does not move.
    expect(lockup?.getAttribute("style")).toContain("width: 111px");
    expect(lockup?.getAttribute("style")).toContain("height: 42px");
    expect(lockup?.getAttribute("aria-hidden")).toBe("true");
  });

  it("en: seed mark + «Mehamakor», no Hebrew lockup image, mark first in LTR", () => {
    const { container } = render(<LogoLockup locale="en" width={111} height={42} />);
    expect(container.querySelectorAll("img")).toHaveLength(0);
    const lockup = container.querySelector('[data-logo-locale="en"]');
    expect(lockup?.getAttribute("dir")).toBe("ltr");
    expect(lockup?.textContent).toBe("Mehamakor");
    expect(lockup?.firstElementChild?.tagName.toLowerCase()).toBe("svg");
    // Decorative: the wrapping link is the accessible name (MEH-3412).
    expect(lockup?.getAttribute("aria-hidden")).toBe("true");
  });
});
