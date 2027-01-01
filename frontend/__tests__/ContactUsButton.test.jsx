// MEH-4821: «כתבו לנו» in the dashboard opens the one contact window.
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";
import ContactUsButton from "@/components/dashboard/ContactUsButton";

const auth = { user: null };
vi.mock("@/lib/auth-context", () => ({ useAuth: () => auth }));
vi.mock("@/components/SupportContactSheet", () => ({
  default: ({ canAsk, onClose }) => <button type="button" data-testid="sheet" data-can-ask={String(canAsk)} onClick={onClose} />,
}));

describe("ContactUsButton", () => {
  it.each([[{ producer_id: "p1" }, "true"], [{ producer_id: null }, "false"]])("opens the window and closes it", (user, canAsk) => {
    auth.user = user;
    render(<NextIntlClientProvider locale="he" messages={he}><form onSubmit={() => { throw new Error("submitted the form around it"); }}><ContactUsButton /></form></NextIntlClientProvider>);
    expect(screen.queryByTestId("sheet")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "כתבו לנו" }));
    expect(screen.getByTestId("sheet")).toHaveAttribute("data-can-ask", canAsk);
    fireEvent.click(screen.getByTestId("sheet"));
    expect(screen.queryByTestId("sheet")).toBeNull();
  });
});
