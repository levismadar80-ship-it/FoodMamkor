import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";

import PageTitle, { LONG_NAME } from "@/components/ui/PageTitle";

/** A long business name takes the smaller size by itself (Sapir 28/12/2026). */
describe("PageTitle kind=card", () => {
  const classes = (name) => {
    render(<PageTitle kind="card">{name}</PageTitle>);
    return screen.getByRole("heading", { level: 1 }).className.split(/\s+/);
  };

  it("a name up to the limit keeps the display size", () => {
    expect(classes("א".repeat(LONG_NAME))).toContain("lg:text-headline-display");
  });

  it("one letter more: a step down at every width", () => {
    const cls = classes("א".repeat(LONG_NAME + 1));
    expect(cls).toEqual(expect.arrayContaining(["text-xl", "md:text-headline-md", "lg:text-headline-lg"]));
    expect(cls).not.toContain("lg:text-headline-display");
  });
});
