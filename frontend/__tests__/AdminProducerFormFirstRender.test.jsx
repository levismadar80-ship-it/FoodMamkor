/**
 * MEH-4208 · MEH-4047 · MEH-3872 — the admin edit form's FIRST render holds
 * the business.
 *
 * The form used to start from an empty state and copy `initial` in from an
 * effect one render later. On the page that frame was painted: the empty form
 * was short, then the licence block, the photo grid, the hours and the buttons
 * appeared under the fields at once, and a phone measured CLS 0.26 (load
 * guard, flows/manual/admin-settings-licence-actions.spec.ts).
 *
 * renderToStaticMarkup runs no effects, so it shows exactly the first render:
 * with the old effect-only fill the name field is empty and this goes red.
 */
import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import ProducerForm from "@/components/admin/ProducerForm";
import { EMPTY_PRODUCER_FORM, formFromInitial } from "@/components/admin/producer-form-initial";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn() },
}));

const INITIAL = {
  name: "מאפיית הבדיקה",
  city: "חיפה",
  producer_license_number: "7654321",
  images: [],
  locations: [{ is_primary: true, lat: 32.8, lng: 35 }],
};

function firstRender(props) {
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <ProducerForm {...props} />
    </NextIntlClientProvider>,
  );
}

describe("admin ProducerForm first render (MEH-4208)", () => {
  it("draws the business's own values before any effect runs", () => {
    const html = firstRender({ initial: INITIAL, producerId: "p1" });
    expect(html).toContain('value="מאפיית הבדיקה"');
    expect(html).toContain('value="7654321"');
  });

  it("draws an empty form when there is no business (the create page)", () => {
    const html = firstRender({});
    // The name field is drawn, and drawn empty.
    const box = document.createElement("div");
    box.innerHTML = html;
    const name = within(box).getByLabelText(he.admin.producers.form.fields.name, { exact: false });
    expect(name).toHaveValue("");
  });

  it("maps the payload as the refill effect does", () => {
    const form = formFromInitial(INITIAL);
    expect(form.name).toBe("מאפיית הבדיקה");
    expect(form.lat).toBe(32.8);
    expect(form.producer_license_number).toBe("7654321");
    expect(form.primary_contact_method).toBe(EMPTY_PRODUCER_FORM.primary_contact_method);
  });
});
