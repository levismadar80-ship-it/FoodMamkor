import { createElement } from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import he from "../messages/he.json";
import en from "../messages/en.json";
import ArrowLink from "@/components/ui/ArrowLink";

vi.mock("@/i18n/navigation", () => ({
  Link: (props) => createElement("a", props),
}));

/** Every text of a messages file that opens or closes with an arrow, also inside a plural. */
function typedArrows(messages) {
  const found = [];
  const walk = (value, path) => {
    if (typeof value === "string") {
      const text = value.trim();
      if (/^[←→]|[←→]$|[←→]\s*\}/.test(text)) found.push(path);
    } else if (value && typeof value === "object") {
      for (const [key, inner] of Object.entries(value)) walk(inner, path ? `${path}.${key}` : key);
    }
  };
  walk(messages, "");
  return found;
}

describe("ui/ArrowLink: one look for «go on to another page» (MEH-4467)", () => {
  it("draws the arrow after the words, and no line at rest", () => {
    render(<ArrowLink href="/season" className="mt-6" data-testid="on">לכל מה שבעונה</ArrowLink>);
    const link = screen.getByTestId("on");
    expect(link.getAttribute("href")).toBe("/season");
    expect(link.textContent).toBe("לכל מה שבעונה");
    expect(link.lastElementChild.tagName.toLowerCase()).toBe("svg");
    expect(link.className).toContain("has-[svg]:no-underline");
    expect(link.className).toContain("mt-6");
  });

  it("takes another link element and keeps the look", () => {
    const Own = (props) => createElement("a", { "data-own": "yes", ...props });
    render(<ArrowLink as={Own} href="/join" data-testid="own">הצטרפות</ArrowLink>);
    expect(screen.getByTestId("own").dataset.own).toBe("yes");
    expect(screen.getByTestId("own").querySelector("svg")).not.toBeNull();
  });

  it("the scan sees a typed arrow, alone and inside a plural, and not a path in a sentence", () => {
    expect(typedArrows({ a: "לכל האירועים ←", b: { c: "{n, plural, one {לסל ←} other {לכל הסלים ←}}" }, d: "→ הקודם", e: "⋮ ← «השהה»: מוריד" }))
      .toEqual(["a", "b.c", "d"]);
  });

  it("no text carries a typed arrow: the component draws it", () => {
    expect({ he: typedArrows(he), en: typedArrows(en) }).toEqual({ he: [], en: [] });
  });
});
