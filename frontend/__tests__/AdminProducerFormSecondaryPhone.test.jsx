/**
 * MEH-3339 — the admin form's second phone: saved with its label, cleared
 * together, and left out of an untouched edit save (the owner edits it too).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import ProducerForm from "@/components/admin/ProducerForm";
import { showToast } from "@/lib/toast";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useParams: () => ({}) }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: { role: "admin" }, loading: false }) }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ showToast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));

const FORM = he.admin.producers.form;
const wrap = (ui) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      {ui}
    </NextIntlClientProvider>,
  );
const save = () => fireEvent.submit(screen.getByRole("button", { name: FORM.submit_update }).closest("form"));
const putBody = () => api.put.mock.calls.find((c) => c[0] === "/admin/producers/p-9")[1];
const INITIAL = { name: "סנדרה", city: "פרדס חנה-כרכור", phone: "0522518862" };

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: [] });
  api.put.mockResolvedValue({ data: {} });
});

describe("Admin ProducerForm — second phone (MEH-3339)", () => {
  it("saves the number with its label", async () => {
    wrap(<ProducerForm producerId="p-9" initial={INITIAL} />);
    await screen.findByText(FORM.sections.basic);
    fireEvent.change(screen.getByLabelText(FORM.fields.secondary_phone), { target: { value: "0522723011" } });
    fireEvent.change(screen.getByLabelText(FORM.fields.secondary_phone_label), { target: { value: "להזמנות" } });
    save();
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(putBody().secondary_phone).toBe("0522723011");
    expect(putBody().secondary_phone_label).toBe("להזמנות");
    expect(putBody().phone).toBe("0522518862"); // the main number is untouched
  });

  it("clearing the number sends just the number (the server clears the label)", async () => {
    wrap(<ProducerForm producerId="p-9" initial={{ ...INITIAL, secondary_phone: "0522723011", secondary_phone_label: "להזמנות" }} />);
    await screen.findByText(FORM.sections.basic);
    fireEvent.change(screen.getByLabelText(FORM.fields.secondary_phone), { target: { value: "" } });
    save();
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(putBody().secondary_phone).toBeNull();
    expect(putBody()).not.toHaveProperty("secondary_phone_label");
  });

  it("a label-only change sends only the label (no stale number)", async () => {
    wrap(<ProducerForm producerId="p-9" initial={{ ...INITIAL, secondary_phone: "0522723011", secondary_phone_label: "להזמנות" }} />);
    await screen.findByText(FORM.sections.basic);
    fireEvent.change(screen.getByLabelText(FORM.fields.secondary_phone_label), { target: { value: "לשאלות" } });
    save();
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(putBody().secondary_phone_label).toBe("לשאלות");
    expect(putBody()).not.toHaveProperty("secondary_phone");
  });

  it("an untouched save leaves both out", async () => {
    wrap(<ProducerForm producerId="p-9" initial={{ ...INITIAL, secondary_phone: "0522723011", secondary_phone_label: "להזמנות" }} />);
    await screen.findByText(FORM.sections.basic);
    save();
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(putBody()).not.toHaveProperty("secondary_phone");
    expect(putBody()).not.toHaveProperty("secondary_phone_label");
  });
});

// MEH-4467: the server now checks an Instagram name; one stored before that
// must not refuse a save that never touched it.
describe("Admin ProducerForm: Instagram travels only when changed", () => {
  it("an untouched value stays out, a changed one is sent", async () => {
    wrap(<ProducerForm producerId="p-9" initial={{ ...INITIAL, instagram: "אין לי" }} />);
    await screen.findByText(FORM.sections.basic);
    save();
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect(putBody()).not.toHaveProperty("instagram");
    fireEvent.change(screen.getByLabelText(new RegExp(FORM.fields.instagram)), { target: { value: "sandra" } });
    save();
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2));
    expect(api.put.mock.calls[1][1].instagram).toBe("sandra");
  });
});

// MEH-4364: a label with no number made «צור עסק» look dead — the 422 lived
// only in a 2.8 s toast at the bottom of a long form.
describe("Admin ProducerForm — label with no number, failed save (MEH-4364)", () => {
  const LABEL_ERROR = "לתווית של הטלפון הנוסף צריך גם מספר";
  const submitCreate = () =>
    fireEvent.submit(screen.getByRole("button", { name: FORM.submit_create }).closest("form"));

  it("a refused create keeps the server's sentence on screen beside the button", async () => {
    api.post.mockRejectedValue({
      response: { status: 422, data: { detail: [{ type: "value_error", loc: ["body"], msg: `Value error, ${LABEL_ERROR}` }] } },
    });
    wrap(<ProducerForm />);
    await screen.findByText(FORM.sections.basic);
    submitCreate();
    const box = await screen.findByTestId("producer-save-error");
    expect(box.textContent).toBe(LABEL_ERROR);
    expect(showToast.error).toHaveBeenCalledWith(LABEL_ERROR); // the toast stays too
    // The next save starts clean: a success leaves no old reason behind.
    api.post.mockResolvedValue({ data: {} });
    submitCreate();
    await waitFor(() => expect(screen.queryByTestId("producer-save-error")).toBeNull());
  });

  it("a duplicate 409 shows its own panel, not the save-error line", async () => {
    api.post.mockRejectedValue({
      response: { status: 409, data: { detail: { code: "DUPLICATE_BUSINESS", matches: [], total: 0 } } },
    });
    wrap(<ProducerForm />);
    await screen.findByText(FORM.sections.basic);
    submitCreate();
    await screen.findByTestId("admin-duplicate-matches");
    expect(screen.queryByTestId("producer-save-error")).toBeNull();
  });
});
