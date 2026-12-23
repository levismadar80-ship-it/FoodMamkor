/**
 * MEH-3625: the forms that resend a whole record also send what they were
 * opened with, and a 409 `edit_conflict` shows its own sentence.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import ProducerForm from "@/components/admin/ProducerForm";
import ProductsSection from "@/components/ProductsSection";
import { CustomQuestionsCard } from "@/app/[locale]/producer/dashboard/edit/cards/CustomQuestionsCard";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useParams: () => ({}) }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: { role: "admin" }, loading: false }) }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ showToast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock("@/components/producer/AlertReachLine", () => ({ default: () => null }));

const wrap = (ui) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      {ui}
    </NextIntlClientProvider>,
  );
const COPY = he.error.api.edit_conflict;
const CONFLICT = { response: { status: 409, data: { detail: { code: "edit_conflict", message: COPY } } } };

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: [] });
  api.put.mockResolvedValue({ data: {} });
});

describe("admin business form", () => {
  const FORM = he.admin.producers.form;
  const INITIAL = { name: "סנדרה", phone: "0522518862", description: "כמו שנפתח", categories: [{ id: "c1" }] };
  const open = async () => {
    wrap(<ProducerForm producerId="p-9" initial={INITIAL} />);
    await screen.findByText(FORM.sections.basic);
  };
  const save = () => fireEvent.click(screen.getByRole("button", { name: FORM.submit_update }));

  it("sends the opening values, not the typed ones", async () => {
    await open();
    fireEvent.change(screen.getByLabelText(FORM.fields.contact_name), { target: { value: "דנה" } });
    save();
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    const [, body] = api.put.mock.calls[0];
    expect(body.contact_name).toBe("דנה");
    expect(body.seen).toMatchObject({ name: "סנדרה", phone: "0522518862", description: "כמו שנפתח", category_ids: ["c1"] });
  });

  it("a conflict shows its own sentence", async () => {
    api.put.mockRejectedValue(CONFLICT);
    await open();
    save();
    await waitFor(() => expect(showToast.error).toHaveBeenCalledWith(COPY));
  });
});

describe("product edit form", () => {
  const P = he.settings.products;
  const PRODUCT = { id: 7, name: "לחם", price_min: 18, price_max: null, image_url: null, description: "ישן" };

  it("after the photo saved itself, the full save has the new photo and the old rest", async () => {
    api.get.mockResolvedValue({ data: [PRODUCT] });
    api.post.mockResolvedValue({ data: { url: "https://cdn.example/new.png" } });
    // Another tab changed the description before the photo went up.
    api.put.mockResolvedValue({ data: { ...PRODUCT, image_url: "https://cdn.example/new.png", description: "חדש" } });
    const { container } = wrap(<ProductsSection />);
    fireEvent.click(await screen.findByRole("button", { name: P.card.edit_aria_template.replace("{name}", "לחם") }));
    fireEvent.change(container.querySelector('input[type="file"]'), {
      target: { files: [new File(["x"], "p.png", { type: "image/png" })] },
    });
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    await screen.findByDisplayValue("ישן");
    fireEvent.click(screen.getByRole("button", { name: P.save_edit_cta }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2));
    expect(api.put.mock.calls[1][1].seen).toMatchObject({
      image_url: "https://cdn.example/new.png",
      description: "ישן",
    });
  });
});

it("the questions card says why it did not save", async () => {
  api.put.mockRejectedValue(CONFLICT);
  wrap(<CustomQuestionsCard profile={{ custom_questions: ["יש חניה?"] }} onSave={vi.fn()} />);
  fireEvent.change(screen.getByDisplayValue("יש חניה?"), { target: { value: "יש חניה בחינם?" } });
  fireEvent.click(screen.getByRole("button", { name: new RegExp(he.dashboard.producer.custom_questions.save ?? "שמ") }));
  await waitFor(() => expect(showToast.error).toHaveBeenCalledWith(COPY));
});
