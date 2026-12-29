import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));

import Pressable from "@/components/ui/Pressable";
import SelectionBar from "@/components/ui/SelectionBar";

const ids = { bar: "bar", count: "count", toggle: "toggle" };

describe("ui/SelectionBar", () => {
  it("draws the bordered box, a polite count, the toggle and the actions", () => {
    const onToggleAll = vi.fn();
    render(
      <SelectionBar text="2 נבחרו" onToggleAll={onToggleAll} toggleText="בחירת הכל" status={<p role="status">נשמר</p>} testIds={ids} className="mb-3">
        <Pressable>פתיחה</Pressable>
      </SelectionBar>,
    );
    expect(screen.getByTestId("bar")).toHaveClass("rounded-md", "border", "border-border", "p-3", "mb-3");
    expect(screen.getByTestId("count")).toHaveAttribute("aria-live", "polite");
    expect(screen.getByTestId("count")).toHaveTextContent("2 נבחרו");
    fireEvent.click(screen.getByRole("button", { name: "בחירת הכל" }));
    expect(onToggleAll).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "פתיחה" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("נשמר");
  });

  it("with nothing to toggle and no actions draws the count alone", () => {
    render(<SelectionBar text="0 נבחרו" testIds={ids} />);
    expect(screen.queryByRole("button")).toBeNull();
    // One row, and no empty box for the actions under it.
    expect(screen.getByTestId("bar").innerHTML.match(/<div/g)).toHaveLength(1);
  });
});
