/**
 * MEH-4467 — opening hours on the admin business form: the owner's day picker,
 * not a line of English text. The value sent keeps the stored format.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import ProducerForm from "@/components/admin/ProducerForm";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useParams: () => ({}) }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: { role: "admin" }, loading: false }) }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ showToast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));

const FORM = he.admin.producers.form;
const ui = (initial) => (
  <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
    <ProducerForm producerId="p-9" initial={initial} />
  </NextIntlClientProvider>
);
const biz = (opening_hours) => ({ name: "סנדרה", city: "פרדס חנה-כרכור", phone: "0522518862", opening_hours });
const save = () => fireEvent.submit(screen.getByRole("button", { name: FORM.submit_update }).closest("form"));
const puts = () => api.put.mock.calls.filter((c) => c[0] === "/admin/producers/p-9");
const dayToggle = (i) => within(screen.getByTestId(`location-hours-day-${i}`)).getByRole("checkbox");

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: [] });
  api.put.mockResolvedValue({ data: {} });
});

describe("Admin ProducerForm opening hours", () => {
  it("shows the stored days as rows and sends an edited day in the stored format", async () => {
    render(ui(biz("Sun-Thu 09:00-18:00, Fri 09:00-14:00")));
    await screen.findByTestId("location-hours");
    fireEvent.click(dayToggle(5));
    save();
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0][1].opening_hours).toBe("Sun-Thu 09:00-18:00");
  });

  it("hours nobody touched are sent back as stored, even when the picker cannot read them", async () => {
    render(ui(biz("בתיאום מראש")));
    expect(await screen.findByTestId("location-hours-unreadable")).toHaveTextContent("בתיאום מראש");
    save();
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0][1].opening_hours).toBe("בתיאום מראש");
  });

  it("an impossible range stops the save and says so", async () => {
    render(ui(biz("Fri 09:00-14:00")));
    await screen.findByTestId("location-hours");
    const selects = within(screen.getByTestId("location-hours-day-5")).getAllByRole("combobox");
    fireEvent.change(selects[2], { target: { value: "09" } }); // closes 09:00, the opening time
    expect(screen.getByTestId("location-hours-error-5")).toBeInTheDocument();
    const scrolled = vi.fn();
    screen.getByTestId("location-hours-error-5").scrollIntoView = scrolled;
    save();
    expect(await screen.findByTestId("hours-invalid-error")).toHaveTextContent(FORM.errors.hours_invalid);
    expect(puts()).toHaveLength(0);
    // The save button is far below the days: the wrong day comes into view.
    expect(scrolled).toHaveBeenCalledWith({ block: "center" });
  });

  it("new business data refills the rows", async () => {
    const { rerender } = render(ui(biz("Sun 09:00-18:00")));
    await screen.findByTestId("location-hours");
    expect(dayToggle(0)).toBeChecked();
    rerender(ui(biz("Mon 09:00-18:00")));
    expect(dayToggle(0)).not.toBeChecked();
    expect(dayToggle(1)).toBeChecked();
  });
});
