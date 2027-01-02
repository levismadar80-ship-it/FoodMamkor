/**
 * MEH-4118 — who a buyer writes to about something she ordered (Sapir
 * 2/1/2027): the business first, in one button that names the order; us when
 * it did not answer; a report at once for fraud or food safety. A business
 * that cannot be read, or has no channel, leaves the line to us. Real he.json.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider, createTranslator } from "next-intl";
import { SWRConfig } from "swr";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock("@/lib/analytics", async (importOriginal) => ({ ...(await importOriginal()), trackEvent: vi.fn() }));
vi.mock("@/lib/contact-tracking", () => ({ trackPrimaryCtaClick: vi.fn() }));

import api from "@/lib/api";
import { trackEvent } from "@/lib/analytics";
import { trackPrimaryCtaClick } from "@/lib/contact-tracking";
import { GetProducerProducersProducerIdGetResponse } from "@/lib/generated/api.zod";
import OrderProblemHelp from "@/components/OrderProblemHelp";
import { contractRow, uuidFor } from "./helpers/contract-row";

const ID = uuidFor("bakery");
const H = he.order_help;
const MESSAGE = "היי, כאן דנה. לגבי ההזמנה שלי דרך מהמקור ליום שישי 4.12, קוד 4821:";
const words = (key) => H[key].replace(/<\/?link>/g, "");
const business = (over = {}) =>
  contractRow(GetProducerProducersProducerIdGetResponse, {
    id: ID,
    name: "המאפייה של רותי",
    primary_contact_method: "whatsapp",
    phone: "0501234567",
    ...over,
  });

const show = (props = {}) =>
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderProblemHelp producerId={ID} kind="order" message={MESSAGE} {...props} />
      </NextIntlClientProvider>
    </SWRConfig>,
  );

async function settled() {
  await waitFor(() => expect(api.get).toHaveBeenCalled());
  await act(async () => {
    await vi.mocked(api.get).mock.results.at(-1)?.value?.catch?.(() => {});
  });
}

beforeEach(() => vi.mocked(api.get).mockClear());

describe("OrderProblemHelp", () => {
  it("control: the fixture parses as a business page", () => {
    expect(GetProducerProducersProducerIdGetResponse.safeParse(business()).success).toBe(true);
  });

  const open = async (over) => {
    vi.mocked(api.get).mockResolvedValue({ data: business(over) });
    show();
    await settled();
    return screen.queryByTestId("primary-contact-button");
  };

  it("WhatsApp: the button is there at once, with the order in the message", async () => {
    const button = await open();
    expect(button.textContent).toBe(H.write);
    expect(new URL(button.getAttribute("href")).searchParams.get("text")).toBe(MESSAGE);
    expect(screen.getByTestId("order-problem").textContent).toContain(words("no_answer"));
  });

  it("us: the contact form, on the order topic and with the business", async () => {
    await open();
    expect(screen.getByTestId("order-problem-contact").getAttribute("href")).toBe(`/contact?topic=order&business=${ID}`);
  });

  it("a mail carries the message too, and a phone says to call", async () => {
    const mail = await open({ primary_contact_method: "email", contact_email: "ruti@example.com" });
    expect(mail.textContent).toBe(H.write);
    expect(mail.getAttribute("href")).toBe(`mailto:ruti@example.com?body=${encodeURIComponent(MESSAGE)}`);
  });

  it("a business that chose the phone: «התקשרו לבית העסק»", async () => {
    const call = await open({ primary_contact_method: "phone" });
    expect(call.textContent).toBe(H.call);
    expect(call.getAttribute("href")).toBe("tel:0501234567");
  });

  it("a website is not a place to write to: the phone instead", async () => {
    const button = await open({ primary_contact_method: "website", website: "https://ruti.example" });
    expect(button.getAttribute("href")).toBe("tel:0501234567");
  });

  it.each([
    ["no channel that reaches a person", { primary_contact_method: "website", website: "https://ruti.example", phone: null }],
    ["no channel at all", { phone: null }],
  ])("%s: no button, and the line to us asks nothing about an answer", async (_name, over) => {
    expect(await open(over)).toBeNull();
    const box = screen.getByTestId("order-problem");
    expect(box.textContent).toContain(words("us_only"));
    expect(box.textContent).not.toContain(words("no_answer"));
    expect(screen.getByTestId("order-problem-report")).toBeTruthy();
  });

  it("a click is not a new contact lead; what she chose is counted, with no business in it", async () => {
    const button = await open();
    vi.mocked(trackPrimaryCtaClick).mockClear();
    vi.mocked(trackEvent).mockClear();
    fireEvent.click(button);
    fireEvent.click(screen.getByTestId("order-problem-contact"));
    fireEvent.click(screen.getByTestId("order-problem-report"));
    expect(trackPrimaryCtaClick).not.toHaveBeenCalled();
    expect(vi.mocked(trackEvent).mock.calls).toEqual([
      ["order_help_clicked", { to: "business", kind: "order" }],
      ["order_help_clicked", { to: "us", kind: "order" }],
      ["order_help_clicked", { to: "report", kind: "order" }],
    ]);
  });

  it("fraud or food safety opens the report on the business, here", async () => {
    await open();
    expect(screen.getByTestId("order-problem").textContent).toContain(words("urgent"));
    fireEvent.click(screen.getByTestId("order-problem-report"));
    expect(await screen.findByText(he.report.form_heading)).toBeTruthy();
  });

  it("a business that cannot be read (hidden, or left the site) leaves only the line to us", async () => {
    // A body that does not parse is no business (rule 19), the same as a 404.
    vi.mocked(api.get).mockResolvedValue({ data: { id: ID } });
    show();
    await settled();
    expect(screen.queryByTestId("primary-contact-button")).toBeNull();
    expect(screen.queryByTestId("order-problem-report")).toBeNull();
    expect(screen.getByTestId("order-problem").textContent).toBe(words("us_only"));
  });

  // Sapir 2/1/2027: «כן, הכול» to the return date of a business on vacation.
  it("a business on vacation says when it is back, above its button; an open one says nothing", async () => {
    const button = await open({ availability_state: "on_vacation", vacation_until: "2099-05-01" });
    const line = screen.getByTestId("order-sheet-vacation");
    expect(line.textContent).toMatch(/^בחופשה · חוזרים ב־.*\d/);
    expect(Boolean(line.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
  });

  it("an open business: no vacation line", async () => {
    await open();
    expect(screen.queryByTestId("order-sheet-vacation")).toBeNull();
  });

  it("from «ההזמנות שלי» (?help=1) it comes into view and takes the focus; otherwise it stays put", async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    try {
      await open();
      expect(scroll).not.toHaveBeenCalled();
      cleanup();
      window.history.replaceState(null, "", "/order/1?help=1");
      await open();
      expect(scroll).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("group", { name: H.title })).toHaveFocus();
    } finally {
      window.history.replaceState(null, "", "/");
      delete Element.prototype.scrollIntoView;
    }
  });

  it("a page that holds the business does not read it again", () => {
    show({ producer: business() });
    expect(api.get).not.toHaveBeenCalled();
    expect(screen.getByTestId("primary-contact-button").textContent).toBe(H.write);
  });
});

describe("the message names what she ordered", () => {
  const t = createTranslator({ locale: "he", messages: he, namespace: "order_help" });
  it.each([
    ["an approved order", "order_text", { name: "דנה", day: "יום שישי 4.12", code: "4821" }, MESSAGE],
    ["an order still waiting: no code yet", "order_text", { name: "דנה", day: "יום שישי 4.12", code: "none" }, "היי, כאן דנה. לגבי ההזמנה שלי דרך מהמקור ליום שישי 4.12:"],
    ["an order with no day", "order_text", { name: "דנה", day: "none", code: "none" }, "היי, כאן דנה. לגבי ההזמנה שלי דרך מהמקור:"],
    ["a bag", "bag_text", { code: "0007" }, "היי, לגבי השריון שלי דרך מהמקור, קוד 0007:"],
    ["a group buy before its codes", "group_text", { title: "שמן זית", code: "none" }, 'היי, הצטרפתי דרך מהמקור לקבוצת הרכישה "שמן זית":'],
  ])("%s", (_name, key, values, expected) => {
    expect(t(key, values)).toBe(expected);
  });
});
