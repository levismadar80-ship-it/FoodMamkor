/**
 * MEH-4035 — «תשובות מוכנות» on the order card.
 *
 * The matrix: no phone → nothing at all · closed (links hidden) · open (all
 * four links shown, each to this customer's WhatsApp with its text and her
 * first name) · open then closed again. Rendered with the real he.json, so a
 * missing key or a changed approved text is read, not assumed.
 *
 * Discrimination: a link that ignores the phone → the href case misses the
 * number; the full name instead of the first → the name case finds «כהן»;
 * the list not hidden while closed → the closed case sees it.
 */
import { describe, it, expect } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "../messages/he.json";
import OrderQuickReplies, { QUICK_REPLIES, replyName } from "@/components/dashboard/orders/OrderQuickReplies";

const Q = he.dashboard.producer.orders.quick_replies;
const ORDER = { customer_phone: "972501234567", customer_name: "דנה כהן" };

// MEH-4518: the toggle lives in the order card's footer bar; this stands in for it.
function Toggled({ label, children }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-expanded={open} aria-controls="panel" onClick={() => setOpen(!open)}>{label}</button>
      {children(open, "panel")}
    </>
  );
}

function renderIt(order = ORDER) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <Toggled label={Q.title}>{(open, id) => <OrderQuickReplies order={order} open={open} panelId={id} />}</Toggled>
    </NextIntlClientProvider>,
  );
}

function decodedText(href) {
  return decodeURIComponent(new URL(href).searchParams.get("text") || "");
}

describe("OrderQuickReplies", () => {
  it("renders nothing for an order with no phone", () => {
    renderIt({ customer_phone: null, customer_name: "דנה" });
    expect(screen.queryByTestId("order-quick-replies")).toBeNull();
  });

  it("starts closed: the toggle is there, the replies are hidden", () => {
    renderIt();
    const toggle = screen.getByRole("button", { name: Q.title });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("link")).toBeNull();
    const list = screen.getByTestId("order-quick-replies").querySelector("ul");
    expect(toggle.getAttribute("aria-controls")).toBe(list.id);
  });

  it("opens to the four replies, each to this customer with its text", () => {
    renderIt();
    fireEvent.click(screen.getByRole("button", { name: Q.title }));
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(QUICK_REPLIES.length);
    QUICK_REPLIES.forEach((key, i) => {
      expect(links[i].textContent).toBe(Q.labels[key]);
      const href = links[i].getAttribute("href");
      expect(href.startsWith("https://wa.me/972501234567?")).toBe(true);
      expect(links[i].getAttribute("target")).toBe("_blank");
      expect(links[i].getAttribute("rel")).toBe("noopener noreferrer");
      expect(decodedText(href)).toBe(Q.texts[key].replace("{name}", "דנה"));
    });
  });

  it("puts her first name only in the text", () => {
    renderIt();
    fireEvent.click(screen.getByRole("button", { name: Q.title }));
    const text = decodedText(screen.getByTestId("order-quick-reply-ready").getAttribute("href"));
    expect(text).toContain("שלום דנה,");
    expect(text).not.toContain("כהן");
  });

  it("closes again on a second tap", () => {
    renderIt();
    const toggle = screen.getByRole("button", { name: Q.title });
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("replyName takes the first word, and a one-word name whole", () => {
    expect(replyName("  דנה   כהן ")).toBe("דנה");
    expect(replyName("רותי")).toBe("רותי");
    expect(replyName(null)).toBe("");
  });

  // MEH-4233: «ההזמנה מוכנה» told a delivery customer to come and collect.
  it("a delivery order's «ready» says it is on its way, a pickup's says to collect", () => {
    renderIt({ ...ORDER, fulfilment: "delivery" });
    fireEvent.click(screen.getByRole("button", { name: Q.title }));
    const delivery = decodedText(screen.getByTestId("order-quick-reply-ready").getAttribute("href"));
    expect(delivery).toBe(Q.texts.ready_delivery.replace("{name}", "דנה"));
    expect(delivery).not.toContain("לאיסוף");
  });

  it("a pickup order keeps the pickup «ready» text", () => {
    renderIt({ ...ORDER, fulfilment: "pickup" });
    fireEvent.click(screen.getByRole("button", { name: Q.title }));
    const pickup = decodedText(screen.getByTestId("order-quick-reply-ready").getAttribute("href"));
    expect(pickup).toBe(Q.texts.ready.replace("{name}", "דנה"));
  });
});
