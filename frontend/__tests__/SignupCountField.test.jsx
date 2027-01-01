/** The number of sign-ups off the site: while it is saved the field keeps the focus, takes no typing and saves once. */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";
import SignupCountField from "@/components/dashboard/SignupCountField";

describe("SignupCountField", () => {
  it("while it saves: enabled, deaf to typing, one save", async () => {
    let done;
    const onSave = vi.fn(() => new Promise((resolve) => { done = resolve; }));
    render(
      <NextIntlClientProvider locale="he" messages={he}>
        <SignupCountField id="n" label="נרשמו" value={2} max={10} onSave={onSave} />
      </NextIntlClientProvider>,
    );
    const field = screen.getByLabelText("נרשמו");
    fireEvent.change(field, { target: { value: "5" } });
    fireEvent.blur(field);
    expect(field).toBeEnabled();
    fireEvent.change(field, { target: { value: "7" } });
    expect(field).toHaveValue(5);
    fireEvent.blur(field);
    expect(onSave.mock.calls).toEqual([[5]]);
    done();
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("נשמר"));
  });
});
