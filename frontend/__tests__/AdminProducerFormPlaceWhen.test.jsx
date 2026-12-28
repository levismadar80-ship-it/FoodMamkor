/**
 * MEH-4006 — the admin create form asks the place question the Google way:
 * one box «קנייה או איסוף במקום», and only while it is ticked, «מתי אפשר
 * להגיע?» with «בשעות קבועות» / «בתיאום מראש» (PlaceWhenField). Before, two
 * place boxes undid each other. The place controls exist on create only
 * (AdminProducerFormDeliveryUnchanged), so this mounts the create form.
 *
 * Same harness as AdminProducerFormPickupHint.test.jsx.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import ProducerForm from "@/components/admin/ProducerForm";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useParams: () => ({}) }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }));

const F = he.admin.producers.form.fields;

function renderForm() {
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <ProducerForm />
    </NextIntlClientProvider>,
  );
}
const placeBox = () => screen.findByRole("checkbox", { name: F.place_onsite });
const when = () => screen.queryByRole("radiogroup", { name: F.place_when });

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: [] });
});

describe("Admin ProducerForm — one place box, «מתי» only when ticked (MEH-4006)", () => {
  it("ticked by default: «בשעות קבועות» picked; no second place box", async () => {
    renderForm();
    expect(await placeBox()).toBeChecked();
    expect(within(when()).getByRole("radio", { name: F.when_onsite })).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByRole("checkbox", { name: F.when_arranged })).toBeNull();
  });

  it("untick hides «מתי»; re-tick shows it again on «בשעות קבועות», not the old pick", async () => {
    renderForm();
    const box = await placeBox();
    fireEvent.click(within(when()).getByRole("radio", { name: F.when_arranged }));
    expect(within(when()).getByRole("radio", { name: F.when_arranged })).toHaveAttribute("aria-checked", "true");

    fireEvent.click(box);
    expect(box).not.toBeChecked();
    expect(when()).toBeNull();

    fireEvent.click(box);
    expect(within(when()).getByRole("radio", { name: F.when_onsite })).toHaveAttribute("aria-checked", "true");
  });
});

it("each diet question keeps its own explanation, in one grid cell (MEH-4467)", async () => {
  renderForm();
  await placeBox();
  const D = he.dashboard.producer.dietaryScope;
  for (const axis of ["vegan", "vegetarian", "gluten"]) {
    const cell = screen.getByTestId(`diet-definition-${axis}`).parentElement;
    expect(within(cell).getAllByRole("combobox")).toHaveLength(1);
    expect(within(cell).getByRole("combobox", { name: D[`q_${axis}`] })).toBeInTheDocument();
  }
});
