import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

// MEH-4000 follow-up: the owner sees how many buyers wait for a product she
// marked «אזל כרגע». 0 → nothing; 1 and many → the plural message with the count.

vi.mock("next-intl", () => ({
  useTranslations: () => (key, values) => (values ? `${key}:${values.count}` : key),
}));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), put: vi.fn() } }));

import { RestockWaiting } from "@/components/dashboard/orders/OrderProductsCard";

describe("RestockWaiting", () => {
  it("shows nothing when nobody waits", () => {
    render(<RestockWaiting count={0} />);
    expect(screen.queryByTestId("restock-waiting-count")).toBeNull();
  });

  it.each([1, 7])("passes the count %i to the plural message", (count) => {
    render(<RestockWaiting count={count} />);
    const line = screen.getByTestId("restock-waiting-count").textContent;
    expect(line).toContain(`owner_waiting:${count}`);
    expect(line).toContain("owner_waiting_note");
  });
});
