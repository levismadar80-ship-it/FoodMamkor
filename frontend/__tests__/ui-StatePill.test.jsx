import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import StatePill from "@/components/ui/StatePill";
import { STATUS_CLASSES } from "@/lib/dashboard-status-classes";

describe("ui/StatePill", () => {
  it.each(Object.keys(STATUS_CLASSES))("draws %s in its own colours", (tone) => {
    render(<StatePill tone={tone} testId="pill">מצב</StatePill>);
    expect(screen.getByTestId("pill")).toHaveClass(...STATUS_CLASSES[tone].split(" "));
  });

  it("a state with no tone, or one it does not know, reads as neutral", () => {
    render(<><StatePill tone={undefined} testId="none">חדש</StatePill><StatePill tone="purple" testId="odd">חדש</StatePill></>);
    for (const id of ["none", "odd"]) expect(screen.getByTestId(id)).toHaveClass("bg-background-alt", "text-fg-muted");
  });

  // MEH-4467: in a list a pill on every row marks nothing; only a state that
  // asks for something or failed stays a pill.
  it.each(["warning", "error"])("in a list, %s is still a pill", (tone) => {
    render(<StatePill inList tone={tone} testId="pill">מצב</StatePill>);
    expect(screen.getByTestId("pill")).toHaveClass("rounded-full", ...STATUS_CLASSES[tone].split(" "));
  });

  it.each(["success", "info", "neutral", undefined])("in a list, %s is plain text", (tone) => {
    render(<StatePill inList tone={tone} testId="pill">מצב</StatePill>);
    const el = screen.getByTestId("pill");
    expect(el).toHaveTextContent("מצב");
    expect(el).not.toHaveClass("rounded-full");
  });
});
