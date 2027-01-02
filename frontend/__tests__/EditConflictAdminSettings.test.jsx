/**
 * MEH-3625: two admins on the settings screen. Each save sends only what this
 * window changed plus what it opened with, and a 409 shows its own sentence.
 * The server's half is tests/test_meh3625_edit_conflict_lists.py.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, fireEvent, waitFor } from "@testing-library/react";
import { renderHe as render } from "./helpers/render-with-he";
import he from "../messages/he.json";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import AdminSettingsPage from "@/app/[locale]/admin/settings/page";
import ChecklistSettings from "@/app/[locale]/admin/settings/ChecklistSettings";
import OrganizerCityCard from "@/app/[locale]/producer/dashboard/edit/OrganizerCityCard";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ showToast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <span data-href={String(href)} {...rest}>{children}</span>,
}));

const COPY = he.error.api.edit_conflict;
const CONFLICT = { response: { status: 409, data: { detail: { code: "edit_conflict", message: COPY } } } };
const FIELDS = he.admin.settings.fields;
const STORED = { holiday_override_enabled: "true", holiday_override_key: "purim", friday_mode_override: "" };
const ITEMS = [{ id: "11111111-1111-1111-1111-111111111111", position: 0, label: "תמונות", hint: null, active: true }];

function answer(url) {
  if (url.startsWith("/admin/checklist-items")) return Promise.resolve({ data: ITEMS });
  if (url === "/auth/passkey") return Promise.resolve({ data: { passkeys: [], has_password: true, recovery_codes_left: 0 } });
  if (url === "/admin/settings/vacation") return Promise.resolve({ data: { active: false } });
  return Promise.resolve({ data: STORED });
}

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockImplementation(answer);
  api.put.mockResolvedValue({ data: {} });
});

const saveSettings = () => {
  fireEvent.click(screen.getByText(he.admin.settings.save.submit));
  fireEvent.click(screen.getByTestId("ask-first-confirm"));
};

describe("admin settings", () => {
  const pick = async (from, to) => fireEvent.change(await screen.findByDisplayValue(from), { target: { value: to } });

  it("sends only the changed key, with the value the server had, and moves it on after the save", async () => {
    render(<AdminSettingsPage />);
    await pick(FIELDS.holiday_purim, "pesach");
    saveSettings();
    await waitFor(() =>
      expect(api.put).toHaveBeenLastCalledWith("/admin/settings", {
        holiday_override_key: "pesach",
        seen: { holiday_override_key: "purim" },
      }),
    );
    await pick(FIELDS.holiday_pesach, "sukkot");
    saveSettings();
    await waitFor(() =>
      expect(api.put).toHaveBeenLastCalledWith("/admin/settings", {
        holiday_override_key: "sukkot",
        seen: { holiday_override_key: "pesach" },
      }),
    );
  });

  it("the question before saving names the setting and its new value in Hebrew, not the stored key (MEH-4821)", async () => {
    render(<AdminSettingsPage />);
    await pick(FIELDS.holiday_purim, "pesach");
    fireEvent.click(screen.getByText(he.admin.settings.save.submit));
    const asked = screen.getByRole("dialog").textContent;
    expect(asked).toContain(`${FIELDS.holiday_key_label}: ${FIELDS.holiday_pesach}`);
    expect(asked).not.toMatch(/holiday_override|→/);
  });

  it("a refused save says why and keeps the choice on screen", async () => {
    api.put.mockRejectedValue(CONFLICT);
    render(<AdminSettingsPage />);
    await pick(FIELDS.holiday_purim, "pesach");
    saveSettings();
    await waitFor(() => expect(showToast.error).toHaveBeenCalledWith(COPY));
    expect(screen.getByDisplayValue(FIELDS.holiday_pesach)).toBeInTheDocument();
  });
});

describe("review checklist", () => {
  it("sends the list as it was opened, and a refused save says why", async () => {
    api.put.mockRejectedValue(CONFLICT);
    render(<ChecklistSettings />);
    fireEvent.click(await screen.findByLabelText("עריכה: \"תמונות\""));
    fireEvent.change(screen.getByDisplayValue("תמונות"), { target: { value: "תמונות חדות" } });
    fireEvent.click(screen.getByText("שמירת הרשימה"));
    expect(await screen.findByText(COPY)).toBeInTheDocument();
    const [, body] = api.put.mock.calls[0];
    expect(body.items[0].label).toBe("תמונות חדות");
    expect(body.seen).toEqual({ items: ITEMS });
  });
});

it("the organizer's city card says why it did not save", async () => {
  api.put.mockRejectedValue(CONFLICT);
  render(<OrganizerCityCard profile={{ city: "חיפה" }} onSave={vi.fn()} />);
  const t = he.dashboard.producer.organizer_city;
  fireEvent.change(screen.getByLabelText(t.label), { target: { value: "עכו" } });
  fireEvent.click(screen.getByRole("button", { name: t.save }));
  expect(await screen.findByText(COPY)).toBeInTheDocument();
});
