// MEH-4821 — «ההזמנה שלך» is one card: a bag and a group buy show the code the
// same way, with the same row of buttons. Rendered with the real messages.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import GroupBuyMemberPanel from "@/components/group-buy/GroupBuyMemberPanel";
import PickupPass from "@/components/public/PickupPass";
import RescueConfirmation from "@/components/rescue/RescueConfirmation";
import he from "../messages/he.json";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock("@/lib/api", () => ({ default: { patch: vi.fn() } }));
afterEach(cleanup);

const show = (ui) => render(<NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{ui}</NextIntlClientProvider>);
const LINKS = { waze: "https://waze.com/ul?ll=32,35", google: "https://maps.google.com/?q=32,35" };
const BAG = {
  id: "b-1", status: "reserved", pickup_code: "4821", price_agorot: 2500, date: "2099-01-02",
  pickup_start: "2099-01-02T14:00:00Z", pickup_end: "2099-01-02T16:00:00Z", cancel_until: "2099-01-02T12:00:00Z",
};
const group = (over = {}, props = {}) => show(
  <GroupBuyMemberPanel
    gb={{
      id: "gb-1", title: "קמח", status: "funded", deadline: "2099-01-01T00:00:00", producer_name: "טחנת אבן",
      pickup_starts_at: "2099-01-02T08:00:00", pickup_ends_at: "2099-01-02T10:00:00", pickup_note: "הנרקיסים 4",
      user_committed: true, user_commit: { quantity: 1, pickup_code: "4821" }, ...over,
    }}
    joinable full={false} cancelling={false} onCancel={() => {}} onChanged={() => {}}
    pickup={{ when: "יום שישי, 10:00–12:00", address: "הנרקיסים 4", links: LINKS }}
    {...props}
  />,
);

describe("one card after every order", () => {
  it("the code of a bag and of a group look the same and say the same", () => {
    show(<RescueConfirmation order={BAG} place={{ name: "מאפייה", address: "הנרקיסים 4" }} />);
    const bag = screen.getByTestId("rescue-confirmation-code");
    const said = screen.getByTestId("rescue-confirmation-say").textContent;
    expect(bag.textContent).toBe("4821");
    expect(said).toBe(he.order_status.code);
    const look = bag.className;
    cleanup();
    group();
    expect(screen.getByTestId("group-buy-pass-code").className).toBe(look);
    expect(screen.getByTestId("group-buy-pass-say").textContent).toBe(said);
  });

  it("a funded group: the place, the way there, the calendar and the sharing", () => {
    group();
    const pass = within(screen.getByTestId("group-buy-pass"));
    expect(pass.getByTestId("group-buy-pass-address").textContent).toBe("הנרקיסים 4");
    for (const id of ["group-buy-nav", "group-buy-add-to-calendar", "group-buy-share-code"]) expect(pass.getByTestId(id)).toBeVisible();
  });

  it("after the deadline the card still says when to come", () => {
    group({}, { joinable: false });
    expect(screen.getByTestId("group-buy-member-when").textContent).toContain("יום שישי, 10:00–12:00");
  });

  it("a group still filling up has no code, so no place, no way there and nothing to share", () => {
    group({ status: "open", user_commit: { quantity: 1, pickup_code: null } });
    for (const id of ["group-buy-pass-code", "group-buy-pass-address", "group-buy-nav", "group-buy-share-code"]) {
      expect(screen.queryByTestId(id)).toBeNull();
    }
  });

  it("a cancelled group shows no card and no code", () => {
    group({ status: "cancelled" });
    expect(screen.queryByTestId("group-buy-pass")).toBeNull();
    expect(document.body.textContent).not.toContain("4821");
  });

  it("with nothing but a title there is no empty line under it", () => {
    show(<PickupPass testId="x" title={<p>כותרת</p>} />);
    expect(screen.getByTestId("x").querySelector(".border-t")).toBeNull();
  });
});
