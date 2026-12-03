// MEH-4229: the admin form shows the owner's caps and counters for the short
// and the full description (it had none; the server cut at 2000 in silence).
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";
import AdminDescriptionFields from "@/components/admin/AdminDescriptionFields";
import { DESC_MAX, TAGLINE_MAX } from "@/lib/business-text-limits";

const L = he.admin.producers.form.fields;

function renderFields(props) {
  const onChange = vi.fn();
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <AdminDescriptionFields tagline="" description="" onChange={onChange} {...props} />
    </NextIntlClientProvider>,
  );
  return onChange;
}

describe("AdminDescriptionFields (MEH-4229)", () => {
  it("caps both fields at the owner's numbers", () => {
    renderFields({ tagline: "מאפייה", description: "לחם" });
    expect(screen.getByLabelText(L.short_description)).toHaveAttribute("maxLength", String(TAGLINE_MAX));
    expect(screen.getByLabelText(L.description_full)).toHaveAttribute("maxLength", String(DESC_MAX));
  });

  it("counts what is typed", () => {
    renderFields({ tagline: "מאפייה", description: "לחם טרי" });
    expect(screen.getByTestId("admin-tagline-count").textContent).toBe(`6/${TAGLINE_MAX}`);
    expect(screen.getByTestId("admin-description-count").textContent).toBe(`7/${DESC_MAX}`);
  });

  it("keeps a saved text longer than the cap whole (no slice)", () => {
    const long = "א".repeat(DESC_MAX + 258);
    renderFields({ description: long });
    expect(screen.getByLabelText(L.description_full).value).toHaveLength(DESC_MAX + 258);
  });

  it("reports edits by field name", () => {
    const onChange = renderFields({});
    fireEvent.change(screen.getByLabelText(L.description_full), { target: { value: "חדש" } });
    expect(onChange).toHaveBeenCalledWith("description", "חדש");
  });
});
