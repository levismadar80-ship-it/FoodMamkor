// The one six-digit code field (components/ui/OneTimeCodeInput.jsx).
import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import OneTimeCodeInput from "@/components/ui/OneTimeCodeInput";

function Field() {
  const [code, setCode] = useState("");
  return <OneTimeCodeInput label="קוד" required value={code} onChange={setCode} />;
}

describe("OneTimeCodeInput", () => {
  it.each([
    ["123456", "123456"],
    ["123 456", "123456"],
    ["123-456", "123456"],
    ["קוד: 123456", "123456"],
    ["1234567", "123456"],
    ["12a", "12"],
  ])("%s → %s", (typed, kept) => {
    render(<Field />);
    const input = screen.getByLabelText(/קוד/);
    fireEvent.change(input, { target: { value: typed } });
    expect(input).toHaveValue(kept);
  });

  it("offers the digit pad and the code from the message, and never cuts a paste", () => {
    render(<Field />);
    const input = screen.getByLabelText(/קוד/);
    expect(input).toHaveAttribute("inputmode", "numeric");
    expect(input).toHaveAttribute("autocomplete", "one-time-code");
    expect(input).toHaveAttribute("dir", "ltr");
    expect(input).toBeRequired();
    expect(input).not.toHaveAttribute("maxlength");
  });
});
