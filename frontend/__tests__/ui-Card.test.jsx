import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import Card from "@/components/ui/Card";
import { boxLook, titleLook, transform } from "../../scripts/codemods/card.mjs";

describe("ui/Card", () => {
  it("draws the one white box as a div with 16px padding by default", () => {
    render(<Card data-testid="c">תוכן</Card>);
    const c = screen.getByTestId("c");
    expect(c.tagName).toBe("DIV");
    expect(c).toHaveTextContent("תוכן");
    expect(c).toHaveClass("rounded-lg", "border", "border-border", "bg-surface", "p-4");
  });

  it("takes the tag, padding, tone, layout classes and any attribute", () => {
    render(<Card as="section" padding="lg" tone="highlight" className="mb-6" aria-label="שעות">א</Card>);
    const c = screen.getByRole("region", { name: "שעות" });
    expect(c).toHaveClass("p-5", "border-primary", "mb-6");
    expect(c).not.toHaveClass("border-border");
  });

  it("passes a ref to the element", () => {
    let node = null;
    render(<Card ref={(n) => { node = n ?? node; }}>א</Card>);
    expect(node?.tagName).toBe("DIV");
  });
});

describe("the card codemod", () => {
  it("moves a panel and its title, keeps the layout classes, and adds the imports", () => {
    const { out, moved } = transform(
      'import X from "@/components/X";\nexport default () => (\n  <section id="a" className="mb-6 bg-surface border border-border rounded-md p-4 md:p-6">\n    <h2 className="font-semibold text-lg mb-2 text-primary">{t("x")}</h2>\n  </section>\n);\n',
    );
    expect(moved).toBe(2);
    expect(out).toContain('<Card as="section" padding="wide" id="a" className="mb-6">');
    expect(out).toContain('<Heading level={2} size={3} className="mb-2 text-primary">{t("x")}</Heading>');
    expect(out).toContain("</Card>");
    expect(out).toContain('import Card from "@/components/ui/Card";');
    expect(transform(out).moved).toBe(0);
  });

  it("leaves a title that takes a light colour from its box", () => {
    const page = (/** @type {string} */ box) => `export default () => <li className="${box}"><h3 className="font-bold text-lg">x</h3></li>;`;
    expect(transform(page("rounded-lg bg-primary p-5 text-background")).moved).toBe(0);
    expect(transform(page("rounded-lg bg-primary/5 p-5")).moved).toBe(1);
  });

  it("leaves a status border, a popover, a small row and a big title alone", () => {
    expect(boxLook("bg-surface border border-danger-200 rounded-lg p-6")).toHaveProperty("left");
    expect(boxLook("absolute bg-surface border border-border rounded-lg p-4")).toBeNull();
    expect(boxLook("bg-surface border border-border rounded-md p-3")).toBeNull();
    expect(titleLook("text-3xl font-bold")).toHaveProperty("left");
    expect(titleLook("sr-only")).toHaveProperty("left");
  });
});
