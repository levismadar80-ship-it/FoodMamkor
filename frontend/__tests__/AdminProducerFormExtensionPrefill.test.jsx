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
    expect(screen.getByTestId("as-draft-checkbox").checked).toBe(true);
    fireEvent.submit(screen.getByRole("button", { name: FORM.submit_create }).closest("form"));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    expect(api.post.mock.calls[0][1]).toMatchObject({ ...PREFILL, as_draft: true });
  });

  it("without a prefill the draft box starts unticked", async () => {
    wrap(<ProducerForm />);
    await screen.findByText(FORM.sections.basic);
    expect(screen.getByTestId("as-draft-checkbox").checked).toBe(false);
  });

  it("on the edit form (producerId) a prefill is ignored", async () => {
    api.get.mockResolvedValue({ data: [] });
    wrap(<ProducerForm producerId="22222222-2222-4222-8222-222222222222" initial={{ name: "שם שמור" }} prefill={PREFILL} />);
    const name = await screen.findByLabelText(FORM.fields.name, { exact: false });
    await waitFor(() => expect(name.value).toBe("שם שמור"));
    expect(screen.queryByTestId("as-draft-checkbox")).toBeNull();
  });

  it("applies once: an edit after the prefill is not put back on re-render", async () => {
    const { rerender } = wrap(<ProducerForm prefill={PREFILL} />);
    const name = await screen.findByLabelText(FORM.fields.name, { exact: false });
    fireEvent.change(name, { target: { value: "שם מתוקן" } });
    rerender(
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <ProducerForm prefill={{ ...PREFILL }} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByLabelText(FORM.fields.name, { exact: false }).value).toBe("שם מתוקן");
  });
});
