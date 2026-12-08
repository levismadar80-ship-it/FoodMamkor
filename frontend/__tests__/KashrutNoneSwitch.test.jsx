/**
 * «בלי תעודת כשרות» — KashrutNoneSwitch (MEH-4476).
 *
 * The owner's statement is a switch that saves on toggle to its own route
 * (PUT /producers/me/kashrut-none, body {declared}); a failed PUT rolls the
 * switch back. The label is the filter chip's own string, so the owner sees
 * the same words as the customer who filters by it.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import KashrutNoneSwitch from "@/app/[locale]/producer/dashboard/edit/cards/KashrutNoneSwitch";

vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn() },
}));

const LABEL = he.filter_axes.no_kashrut_certificate.label;
const HELPER = he.dashboard.producer.kashrut.none_helper;

function renderSwitch(profile = {}) {
  const onSave = vi.fn();
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <KashrutNoneSwitch profile={profile} onSave={onSave} />
    </NextIntlClientProvider>,
  );
  return { onSave };
}

const toggle = () => screen.getByRole("switch", { name: LABEL });

describe("KashrutNoneSwitch", () => {
  beforeEach(() => {
    api.put.mockReset();
    api.put.mockResolvedValue({ data: {} });
  });

  it("shows the filter's words and the where-it-appears line", () => {
    renderSwitch();
    expect(LABEL).toBe("בלי תעודת כשרות");
    expect(screen.getByText(HELPER)).toBeInTheDocument();
  });

  it("seeds from no_kashrut_certificate", () => {
    renderSwitch({ no_kashrut_certificate: true });
    expect(toggle()).toHaveAttribute("aria-checked", "true");
  });

  it("toggling on saves at once to its own route with {declared: true}", async () => {
    const { onSave } = renderSwitch({ no_kashrut_certificate: false });
    fireEvent.click(toggle());
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect(api.put.mock.calls[0]).toEqual(["/producers/me/kashrut-none", { declared: true }]);
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ no_kashrut_certificate: true }));
    expect(toggle()).toHaveAttribute("aria-checked", "true");
  });

  it("a failed save puts the switch back", async () => {
    api.put.mockRejectedValue({ response: { data: { detail: "השמירה נכשלה בבדיקה" } } });
    const { onSave } = renderSwitch({ no_kashrut_certificate: true });
    fireEvent.click(toggle());
    await waitFor(() => expect(toggle()).toHaveAttribute("aria-checked", "true"));
    expect(api.put.mock.calls[0]).toEqual(["/producers/me/kashrut-none", { declared: false }]);
    expect(onSave).not.toHaveBeenCalled();
    expect(await screen.findByText("השמירה נכשלה בבדיקה")).toBeInTheDocument();
  });
});
