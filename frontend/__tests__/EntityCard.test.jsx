/**
 * MEH-4821 — the one card of a page about one thing (an event, a workshop, a
 * bag, a group buy): its head, the business row in it, the ticket with the
 * dashed line and the small actions. How they look is measured in a browser
 * (e2e/_entity-card-check.mjs); here, what each part says and when.
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ prefetch: () => {} }),
  Link: ({ children, href, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));

import EntityHead from "@/components/business/EntityHead";
import { TicketAction, TicketStub } from "@/components/business/EntityTicket";
import NavigateButton from "@/components/NavigateButton";
import { MapPin } from "@phosphor-icons/react";

const show = (ui) => render(<NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{ui}</NextIntlClientProvider>);
const BUSINESS = { name: "מאפיית שקד", href: "/shaked", city: "חיפה", avg_rating: 4.6, reviews_count: 12 };
const LINKS = { waze: "https://waze.com/ul?q=x", google: "https://www.google.com/maps/dir/?api=1&destination=x" };

describe("the head", () => {
  it("title, then the business: one link with its name, rating and town", () => {
    show(<EntityHead testId="thing" title="סדנת לחם" business={BUSINESS} />);
    const row = screen.getByTestId("thing-business");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("סדנת לחם");
    expect(row).toHaveAttribute("href", "/shaked");
    expect(row).toHaveTextContent("מאפיית שקד");
    expect(row).toHaveTextContent("חיפה");
    expect(within(row).getByTestId("thing-business-rating")).toBeInTheDocument();
    expect(row).not.toHaveTextContent(he.events.detail.organized_by.replace(":", ""));
  });

  it("an organizer is called one; with no page to go to the row is no link", () => {
    show(<EntityHead testId="thing" title="שוק" {...{ role: "organizer" }} business={{ name: "שוק גלם" }} />);
    expect(screen.getByTestId("thing-business")).toHaveTextContent(he.events.detail.organized_by.replace(":", ""));
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("no business name: no row at all", () => {
    show(<EntityHead testId="thing" title="שוק" business={{ name: null }} />);
    expect(screen.queryByTestId("thing-business")).toBeNull();
  });
});

describe("the stub after the dashed line", () => {
  it("a button to press: the chat button steps aside", () => {
    show(<TicketStub price="220 ₪" note="לאדם" action={<span>הרשמה</span>} />);
    expect(screen.getByTestId("ticket-stub")).toHaveTextContent("220 ₪לאדםהרשמה");
    expect(screen.getByTestId("ticket-stub")).toHaveAttribute("data-chat-hide");
  });

  it("nothing to press: the chat button stays, and an empty row of actions is not drawn", () => {
    show(<TicketStub price="220 ₪" actions={[null, false]} />);
    expect(screen.getByTestId("ticket-stub")).not.toHaveAttribute("data-chat-hide");
    expect(screen.queryByTestId("ticket-actions")).toBeNull();
  });

  it("the small actions: a link or a button, each with its word", () => {
    const onClick = vi.fn();
    show(<TicketStub actions={[
      <TicketAction key="a" icon={MapPin} label="שאלה" href="https://wa.me/972" newTab />,
      <TicketAction key="b" icon={MapPin} label="ליומן" onClick={onClick} />,
    ]} />);
    const row = screen.getByTestId("ticket-actions");
    expect(within(row).getByRole("link", { name: /שאלה/ })).toHaveAttribute("target", "_blank");
    fireEvent.click(within(row).getByRole("button", { name: "ליומן" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe("«ניווט»", () => {
  it("one word in the row; the two apps in a window that closes", () => {
    show(<NavigateButton look="action" links={LINKS} testId="nav" />);
    expect(screen.queryByTestId("nav-links")).toBeNull();
    fireEvent.click(screen.getByTestId("nav"));
    const window_ = screen.getByTestId("nav-window");
    expect(within(within(window_).getByTestId("nav-links")).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual([LINKS.waze, LINKS.google]);
    fireEvent.click(within(window_).getByRole("button", { name: he.common.aria.close }));
    expect(screen.queryByTestId("nav-window")).toBeNull();
  });

  it("no address: nothing", () => {
    show(<NavigateButton look="action" links={null} testId="nav" />);
    expect(screen.queryByTestId("nav")).toBeNull();
  });
});
