/**
 * MEH-4351 — the admin's «מפתח חג לבדיקה» list is the site region's holiday
 * pack, in calendar order, each with its admin label. It used to be seven
 * typed <option>s, which a second country's pack would never have reached.
 */
import { describe, it, expect, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderHe as render } from "./helpers/render-with-he";
import he from "../messages/he.json";
import api from "@/lib/api";
import AdminSettingsPage from "@/app/[locale]/admin/settings/page";
import { HOLIDAYS } from "@/lib/holidays";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={typeof href === "string" ? href : "#"} {...rest}>{children}</a>,
}));

const FIELDS = he.admin.settings.fields;

function answer(url) {
  if (url.startsWith("/admin/checklist-items")) return Promise.resolve({ data: [] });
  if (url === "/auth/passkey") return Promise.resolve({ data: { passkeys: [], has_password: true, recovery_codes_left: 0 } });
  if (url === "/admin/settings/vacation") return Promise.resolve({ data: { active: false } });
  return Promise.resolve({ data: { holiday_override_enabled: "true", holiday_override_key: "purim" } });
}

describe("admin holiday override list (MEH-4351)", () => {
  it("offers «none» and then every holiday of the site pack, in its order, with its label", async () => {
    api.get.mockImplementation(answer);
    render(<AdminSettingsPage />);
    const select = await screen.findByDisplayValue(FIELDS.holiday_purim);
    const options = [...select.querySelectorAll("option")];
    expect(options.map((o) => o.value)).toEqual([
      "", "rosh_hashana", "sukkot", "chanuka", "tu_bishvat", "purim", "pesach", "shavuot",
    ]);
    expect(options.map((o) => o.textContent)).toEqual([
      FIELDS.holiday_none,
      ...Object.keys(HOLIDAYS).map((k) => FIELDS[`holiday_${k}`]),
    ]);
    expect(options).toHaveLength(8);
  });
});
