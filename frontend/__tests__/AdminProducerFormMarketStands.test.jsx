/**
 * MEH-4423: an admin creating a business that sells only at a market stand
 * gives its stands, as registration step 2 does. Before, the create form sent
 * `sells_at_markets: true` with no stand, and the page said «דוכן בשוק» with
 * no market on it (the server now answers 422 too).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import ProducerForm from "@/components/admin/ProducerForm";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn() },
}));

function renderForm(props = {}) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <ProducerForm {...props} />
    </NextIntlClientProvider>,
  );
}

const submit = () => screen.getByRole("button", { name: he.admin.producers.form.submit_create });

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: [] });
  api.post.mockResolvedValue({ data: {} });
});

describe("admin create — «דוכן בשוק»", () => {
  it("unticked: no stand rows and no stand message", () => {
    renderForm();
    expect(screen.queryByTestId("register-market-stands")).toBeNull();
    expect(screen.queryByTestId("admin-market-stands-error")).toBeNull();
  });

  it("ticked with no stand: the rows open, the reason shows, and save is off", () => {
    renderForm();
    fireEvent.click(screen.getByTestId("admin-sells-at-markets"));
    const rows = screen.getByTestId("register-market-stands");
    expect(within(rows).getAllByRole("textbox").length).toBeGreaterThanOrEqual(2); // name, town, hours
    expect(screen.getByTestId("admin-market-stands-error").textContent).toBe(he.market_stands.required_none);
    expect(submit().disabled).toBe(true);
  });

  it("unticked again: the rows and the reason go away", () => {
    renderForm();
    fireEvent.click(screen.getByTestId("admin-sells-at-markets"));
    fireEvent.click(screen.getByTestId("admin-sells-at-markets"));
    expect(screen.queryByTestId("register-market-stands")).toBeNull();
    expect(screen.queryByTestId("admin-market-stands-error")).toBeNull();
  });
});
