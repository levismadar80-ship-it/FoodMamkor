/**
 * MEH-4467: «בדוק» on /admin/settings really sends (a WhatsApp message, a
 * Cloudinary call). A double press sent it twice, and the second service's
 * answer erased the first one's.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import { renderHe as render } from "./helpers/render-with-he";
import he from "../messages/he.json";
import api from "@/lib/api";
import AdminSettingsPage from "@/app/[locale]/admin/settings/page";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={typeof href === "string" ? href : "#"} {...rest}>{children}</a>,
}));

const { test_btn: PRESS, connected: CONNECTED } = he.admin.settings.tests;
const READS = {
  "/auth/passkey": { passkeys: [], has_password: true, recovery_codes_left: 0 },
  "/admin/settings/vacation": { active: false },
  "/admin/settings": { friday_mode_override: "false" },
};
const button = (service) => screen.findByRole("button", { name: `${PRESS} ${service}` });
/** @type {Record<string, (answer: { data: { ok: boolean } }) => void>} */
let answers;

beforeEach(() => {
  answers = {};
  api.get.mockImplementation((url) => Promise.resolve({ data: READS[url] ?? [] }));
  api.post.mockReset().mockImplementation((url) => new Promise((resolve) => { answers[url.split("/").pop()] = resolve; }));
});

describe("admin settings: the service checks", () => {
  it("a double press sends one check, and the button works again after the answer", async () => {
    render(<AdminSettingsPage />);
    const whatsapp = await button("WhatsApp");
    fireEvent.click(whatsapp);
    fireEvent.click(whatsapp);
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(whatsapp).toBeDisabled();
    await act(async () => answers.whatsapp({ data: { ok: true } }));
    expect(whatsapp).toBeEnabled();
  });

  it("two services checked at once keep both answers", async () => {
    render(<AdminSettingsPage />);
    fireEvent.click(await button("WhatsApp"));
    fireEvent.click(await button("Cloudinary"));
    await act(async () => answers.whatsapp({ data: { ok: true } }));
    await act(async () => answers.cloudinary({ data: { ok: true } }));
    expect(screen.getAllByText(CONNECTED)).toHaveLength(2);
  });
});
