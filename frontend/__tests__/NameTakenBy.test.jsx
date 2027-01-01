// @ts-check
/**
 * Module:   NameTakenBy.test
 * Purpose:  MEH-1872: the admin sees who has the requested name before she
 *           decides: nobody, one, many, the same name or only a similar one.
 * Related:  components/admin/NameTakenBy.jsx.
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";
import NameTakenBy from "@/components/admin/NameTakenBy";

const business = (/** @type {number} */ n, same = false) => ({
  id: `b${n}`, name: `לחם הכפר ${n}`, status: "approved", same,
});
const show = (/** @type {any} */ businesses) =>
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <NameTakenBy businesses={businesses} />
    </NextIntlClientProvider>
  );

describe("who has the requested name", () => {
  it.each([[undefined], [[]]])("shows nothing when nobody has it (%s)", (businesses) => {
    show(businesses);
    expect(screen.queryByTestId("name-taken-by")).toBeNull();
  });

  it("links the one business that has the same name, and not the similar one", () => {
    show([business(1, true), business(2)]);
    expect(screen.getByText("השם כבר תפוס אצל")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "לחם הכפר 1" })).toHaveAttribute(
      "href", expect.stringContaining("/admin/producers/b1/edit")
    );
  });

  it("says «similar» when no name is the same, and counts the ones past three", () => {
    show([1, 2, 3, 4, 5].map((n) => business(n)));
    expect(screen.getByText("יש שם דומה אצל")).toBeInTheDocument();
    expect(screen.getAllByRole("link")).toHaveLength(3);
    expect(screen.getByText("ועוד שני בתי עסק")).toBeInTheDocument();
  });
});
