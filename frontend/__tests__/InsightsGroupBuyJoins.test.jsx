import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import GroupBuyJoinsLine from "@/components/producer/GroupBuyJoinsLine";

/**
 * Group-buy joins on «תובנות»: 0 → hidden · missing key → hidden · 1 · many.
 */

function show(joins) {
  return render(
    <NextIntlClientProvider locale="he" messages={he}>
      <GroupBuyJoinsLine joins={joins} />
    </NextIntlClientProvider>,
  );
}
const line = () => screen.queryByTestId("insights-group-buy-joins");

describe("GroupBuyJoinsLine", () => {
  it("is hidden at 0 joins", () => {
    show({ people: 0, units: 0 });
    expect(line()).toBeNull();
  });

  it("is hidden on a payload without the key", () => {
    show(undefined);
    expect(line()).toBeNull();
  });

  it("reads one join in the singular", () => {
    show({ people: 1, units: 1 });
    expect(line()?.textContent).toContain("הצטרפות אחת");
    expect(line()?.textContent).toContain("יחידה אחת");
  });

  it("reads two joins in the dual", () => {
    show({ people: 2, units: 2 });
    expect(line()?.textContent).toContain("שתי הצטרפויות");
    expect(line()?.textContent).toContain("שתי יחידות");
  });

  it("reads many joins with their units", () => {
    show({ people: 3, units: 7 });
    expect(line()?.textContent).toContain("3 הצטרפויות");
    expect(line()?.textContent).toContain("7 יחידות");
  });
});
