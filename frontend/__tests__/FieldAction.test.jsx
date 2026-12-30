// MEH-4467 (Sapir 26/12/2026): one field, its button inside it.
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import FieldAction from "@/components/ui/FieldAction";

vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));

const setup = (props) => {
  const onSubmit = vi.fn((e) => e.preventDefault());
  render(
    <form onSubmit={onSubmit}>
      <FieldAction id="f" label="כתובת מייל" action="להירשם" type="email" {...props} />
    </form>,
  );
  return onSubmit;
};

describe("FieldAction", () => {
  it("names the field for a screen reader and inside the empty field", () => {
    setup();
    expect(screen.getByLabelText("כתובת מייל")).toHaveAttribute("placeholder", "כתובת מייל");
  });

  it("sends the form from the worded button", () => {
    const onSubmit = setup();
    fireEvent.click(screen.getByRole("button", { name: "להירשם" }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("does not send twice while it is sending", () => {
    const onSubmit = setup({ loading: true });
    fireEvent.click(screen.getByRole("button"));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("clear: an X only while there is text; it empties the field and keeps the cursor in it", () => {
    const onClear = vi.fn();
    const field = (value) => <FieldAction id="f" label="חיפוש" action="חיפוש" value={value} onChange={() => {}} clear={{ label: "ניקוי החיפוש", onClear }} />;
    const { rerender } = render(field(""));
    expect(screen.queryByRole("button", { name: "ניקוי החיפוש" })).toBeNull();
    rerender(field("לחם"));
    fireEvent.click(screen.getByRole("button", { name: "ניקוי החיפוש" }));
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("חיפוש")).toHaveFocus();
  });

  // Sapir 30/12/2026: the pickup code, the search in Google and the presence check.
  it("labelAbove: the name is seen over the field, not written inside it", () => {
    setup({ labelAbove: true });
    expect(screen.getByLabelText("כתובת מייל")).not.toHaveAttribute("placeholder");
    expect(screen.getByText("כתובת מייל")).not.toHaveClass("sr-only");
  });

  it("actionHref: the action is a link that opens the address in a new tab", () => {
    setup({ actionHref: "https://www.google.com/maps", actionTestId: "go" });
    const link = screen.getByRole("link", { name: "להירשם" });
    expect(link).toHaveAttribute("href", "https://www.google.com/maps");
    expect(link).toHaveAttribute("target", "_blank");
    expect(screen.queryByRole("button")).toBeNull();
  });
});
