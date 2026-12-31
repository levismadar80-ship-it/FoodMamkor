/** MEH-4467: a price that did not load, a refused send and a menu that did
 * not load are all said to the buyer. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";

vi.mock("@/i18n/navigation", async () => ({ Link: (await import("next/link")).default, useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn(), get: vi.fn() } }));

import api from "@/lib/api";
import OrderSheet from "@/components/public/OrderSheet";
import { SendError } from "@/components/public/OrderErrors";
import { loadOrderMenu } from "@/lib/order-cart";
import { statusView } from "@/lib/buyer-order";

const PRODUCER = "7e57a6f0-0000-4000-8000-000000000007";
const BREAD = "0a000000-0000-4000-8000-00000000000a";
const S = he.producer.detail.order_sheet;
const product = { id: BREAD, name: "חלה", image_url: null, price_min_agorot: 2800, price_max_agorot: 2800, price_unit: "unit", price_is_estimate: false, in_stock: true, contains_alcohol: false };

const sheet = (cutoff) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderSheet
        producer={{ id: PRODUCER }}
        menu={{ producer_id: PRODUCER, min_order_agorot: null, cancel_cutoff_hours: cutoff, lead_time_hours: 0, business_id_number: "512345679", products: [product], pickup_points: [], slots: [{ start: "2099-11-20T08:00:00Z", end: "2099-11-20T09:00:00Z", fulfilment: "pickup", alcohol_ok: true }] }}
        picks={{ [BREAD]: 1 }}
        onClose={() => {}}
      />
    </NextIntlClientProvider>,
  );

afterEach(() => vi.mocked(api.post).mockReset());

describe("the order sheet says what failed", () => {
  it("a price that did not load: says so, and «נסו שוב» asks again", async () => {
    vi.mocked(api.post).mockRejectedValue({ response: { status: 500, data: "boom" } });
    sheet(12);
    fireEvent.click(await screen.findByRole("button", { name: he.error.retry }, { timeout: 3000 }));
    await vi.waitFor(() => expect(api.post).toHaveBeenCalledTimes(2), { timeout: 3000 });
  });

  it("a refused send is brought into view and takes focus", () => {
    const into = vi.fn();
    Element.prototype.scrollIntoView = into;
    render(<SendError text="צריך לאשר את הטלפון בקוד" />);
    expect(into).toHaveBeenCalledWith({ block: "center" });
    expect(screen.getByTestId("order-send-error")).toHaveFocus();
    delete Element.prototype.scrollIntoView;
  });

  it("is brought into view again when the new sum pushed it down, and never by a later edit (MEH-3216)", () => {
    const into = vi.fn();
    Element.prototype.scrollIntoView = into;
    const { rerender } = render(<SendError text="המחיר השתנה" pricing />);
    expect(into).toHaveBeenCalledTimes(1);
    rerender(<SendError text="המחיר השתנה" pricing={false} />);
    expect(into).toHaveBeenCalledTimes(2);
    // She changes an amount: the sum is read again, the old message stays put.
    rerender(<SendError text="המחיר השתנה" pricing />);
    rerender(<SendError text="המחיר השתנה" pricing={false} />);
    expect(into).toHaveBeenCalledTimes(2);
    delete Element.prototype.scrollIntoView;
  });
});

describe("the menu read and the order headline", () => {
  it.each([[500, 1], [404, 0]])("a %i on the menu counts as a failure %i time(s)", async (status, times) => {
    vi.mocked(api.get).mockRejectedValue({ response: { status } });
    const onFail = vi.fn();
    expect(await loadOrderMenu(PRODUCER, onFail)).toBeNull();
    expect(onFail).toHaveBeenCalledTimes(times);
  });

  it("a proposal she did not answer is not blamed on the business", () => {
    expect(statusView({ status: "expired", lapsed_proposal: true }).headline).toBe("expired_proposal");
    expect(statusView({ status: "expired", lapsed_proposal: false }).headline).toBe("expired");
  });
});
