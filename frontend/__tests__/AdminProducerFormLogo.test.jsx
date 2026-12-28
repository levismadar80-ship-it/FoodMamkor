/**
 * MEH-3611 (admin half) — the logo on the admin form: an upload is saved with
 * the form, «הסרת הלוגו» clears it, an untouched edit save leaves it out (the
 * owner edits it too, LogoCard), and the create form sends it.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import ProducerForm from "@/components/admin/ProducerForm";
import { optimizeCloudinary } from "@/lib/cloudinary"; // MEH-4190: previews ask for the stored copy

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

const LOGO = "https://res.cloudinary.com/x/image/upload/v1/mehamakor/u/a/logo.jpg";
const NEW_LOGO = "https://res.cloudinary.com/x/image/upload/v1/mehamakor/u/a/new.jpg";

describe("Admin ProducerForm — logo (MEH-3611)", () => {
  it("an uploaded logo is saved with the form", async () => {
    api.post.mockResolvedValue({ data: { url: NEW_LOGO } });
    wrap(<ProducerForm producerId="p-9" initial={{ ...INITIAL, logo_url: LOGO }} />);
    await screen.findByText(FORM.sections.basic);
    fireEvent.change(screen.getByTestId("admin-logo-input"), { target: { files: [new File(["x"], "l.png", { type: "image/png" })] } });
    await waitFor(() => expect(screen.getByTestId("admin-logo-preview").getAttribute("src")).toBe(optimizeCloudinary(NEW_LOGO, { width: 320 })));
    save();
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(putBody().logo_url).toBe(NEW_LOGO);
  });

  it("removing the logo sends null", async () => {
    wrap(<ProducerForm producerId="p-9" initial={{ ...INITIAL, logo_url: LOGO }} />);
    await screen.findByText(FORM.sections.basic);
    fireEvent.click(screen.getByTestId("admin-logo-remove"));
    save();
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(putBody().logo_url).toBeNull();
  });

  it("an untouched save leaves the logo out", async () => {
    wrap(<ProducerForm producerId="p-9" initial={{ ...INITIAL, logo_url: LOGO }} />);
    await screen.findByText(FORM.sections.basic);
    save();
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(putBody()).not.toHaveProperty("logo_url");
  });
});
