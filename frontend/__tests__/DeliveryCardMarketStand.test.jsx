/**
 * MEH-4423 (T9): «דוכן בשוק» in the owner's DeliveryCard — a stand alone is a
 * way to reach customers, and the flag reaches PUT /producers/me.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { DeliveryCard } from "@/app/[locale]/producer/dashboard/edit/cards";
import { shownText } from "./helpers/shown-text";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn() },
}));

const D = he.dashboard.producer.delivery;
const S = he.market_stands;

function wrap(ui) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      {ui}
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: [] });
  api.put.mockResolvedValue({ data: {} });
});

describe("DeliveryCard — market stand", () => {
  it("closed: unticked, no hint", () => {
    wrap(<DeliveryCard profile={{ has_physical_location: true, offers_delivery: false }} onSave={vi.fn()} />);
    expect(screen.getByRole("checkbox", { name: S.field_label })).not.toBeChecked();
    expect(screen.queryByText(shownText(S.field_hint))).toBeNull();
  });

  it("a stand-only business can save, and sells_at_markets is sent", async () => {
    wrap(<DeliveryCard profile={{ has_physical_location: true, offers_delivery: false }} onSave={vi.fn()} />);
    fireEvent.click(screen.getByTestId("delivery-place-onsite"));
    expect(screen.getByText(D.type_validation)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: S.field_label }));
    expect(screen.getByText(shownText(S.field_hint))).toBeInTheDocument();
    expect(screen.queryByText(D.type_validation)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: D.save_cta }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect(api.put.mock.calls[0][1]).toMatchObject({
      has_physical_location: false,
      offers_delivery: false,
      sells_at_markets: true,
    });
  });
});
