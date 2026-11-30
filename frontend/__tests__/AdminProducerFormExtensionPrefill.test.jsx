/**
 * MEH-4049 — ProducerForm's `prefill` (values from the «הוסף למהמקור»
 * extension): seeds the CREATE form, ticks «טיוטה», and the create posts them
 * with as_draft. On edit (producerId) it is ignored.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import ProducerForm from "@/components/admin/ProducerForm";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  useParams: () => ({}),
}));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: { role: "admin" }, loading: false }),
}));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn() },
}));
vi.mock("@/lib/toast", () => ({ showToast: { error: vi.fn(), success: vi.fn() } }));

const FORM = he.admin.producers.form;
const PREFILL = { name: "דבש הרמה", phone: "0521234567", instagram: "dvash_harama", admin_notes: "נוצר בתוסף" };

const wrap = (ui) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      {ui}
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: [] });
});

describe("ProducerForm prefill (MEH-4049)", () => {
  it("fills the create form, ticks the draft box, and creates a draft", async () => {
    api.post.mockResolvedValue({ data: { id: "11111111-1111-4111-8111-111111111111" } });
    wrap(<ProducerForm prefill={PREFILL} />);
    const name = await screen.findByLabelText(FORM.fields.name, { exact: false });
    expect(name.value).toBe("דבש הרמה");
    expect(screen.getByTestId("as-draft-checkbox").querySelector("input")?.checked ?? screen.getByTestId("as-draft-checkbox").checked).toBe(true);
    fireEvent.submit(screen.getByRole("button", { name: FORM.submit_create }).closest("form"));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    expect(api.post.mock.calls[0][1]).toMatchObject({ ...PREFILL, as_draft: true });
  });

  it("without a prefill the draft box starts unticked", async () => {
    wrap(<ProducerForm />);
    await screen.findByText(FORM.sections.basic);
    const box = screen.getByTestId("as-draft-checkbox");
    expect(box.querySelector("input")?.checked ?? box.checked).toBe(false);
  });
});
