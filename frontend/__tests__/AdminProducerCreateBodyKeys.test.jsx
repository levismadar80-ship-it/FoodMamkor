/**
 * What the «הוספת בית עסק» form sends, the server knows.
 *
 * FastAPI drops a body field its schema does not name and still answers 201, so
 * opening hours, the founding year and nine more were typed, «saved» and lost
 * (found 25/12/2026 by filling the form and reading it back). This compares the
 * real body of a create with the schema in backend/openapi.json.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import ProducerForm from "@/components/admin/ProducerForm";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }));
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/toast", () => ({ showToast: toastMock }));

const openapi = JSON.parse(readFileSync(path.resolve(__dirname, "../../backend/openapi.json"), "utf8"));
const known = new Set(Object.keys(openapi.components.schemas.ProducerAdminCreate.properties));

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: [] });
  api.post.mockResolvedValue({ data: { id: "p-1" } });
});

describe("Admin ProducerForm create", () => {
  it("sends no field the create schema would drop", async () => {
    render(
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <ProducerForm />
      </NextIntlClientProvider>,
    );
    const name = await screen.findByLabelText(/שם העסק/);
    fireEvent.change(name, { target: { value: "עסק לבדיקה" } });
    fireEvent.submit(name.closest("form"));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    const [url, body] = api.post.mock.calls[0];
    expect(url).toBe("/admin/producers");
    expect(Object.keys(body)).toContain("opening_hours");
    expect(Object.keys(body).filter((key) => !known.has(key))).toEqual([]);
    // The page moves on right after the save, so the save has to say so.
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith("בית העסק נוסף"));
  });
});
