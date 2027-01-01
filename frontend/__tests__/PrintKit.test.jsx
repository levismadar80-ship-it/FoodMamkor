import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "../messages/he.json";

/**
 * MEH-3557 — the print kit on /producer/dashboard/qr-card.
 *
 * Renders the real page (api, auth and router stubbed) and drives the picker.
 * Discrimination: render one sticker instead of STICKER_COUNT → the count case
 * goes red; drop `flipped` on the top half → the rotate case goes red; read the
 * hint from a fixed key → the hint case goes red; put an <a> in a layout → the
 * no-anchor case goes red.
 */

const qr = vi.hoisted(() => ({ never: false }));
const me = vi.hoisted(() => ({ error: /** @type {any} */ (null) }));
vi.mock("qrcode", () => ({
  default: { toString: () => (qr.never ? new Promise(() => {}) : Promise.resolve("<svg data-testid='stub-qr'></svg>")) },
}));

const replace = vi.fn();
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  Link: ({ href, children, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: { id: 1, role: "producer" }, loading: false }),
}));

const producer = {
  id: "0b5f2c18-7a44-4d6e-9f31-2c8a5e7b1d90",
  slug: "lechem-shel-dana",
  name: "הלחם של דנה",
  status: "approved",
  kind: "producer",
};
vi.mock("@/lib/api", () => ({ default: { get: () => (me.error ? Promise.reject(me.error) : Promise.resolve({ data: producer })) } }));
vi.mock("@/lib/producer-completeness", () => ({
  producerCompleteness: () => ({ missing: [] }),
}));

import QrCardPage from "@/app/[locale]/producer/dashboard/qr-card/page";

async function renderPage() {
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <QrCardPage />
    </NextIntlClientProvider>,
  );
  await screen.findByTestId("print-kit-a6");
}

const pick = (f) => fireEvent.click(screen.getByTestId(`print-kit-format-${f}`));

describe("print kit", () => {
  beforeEach(() => { replace.mockClear(); me.error = null; });

  it("a dropped connection says so and stays; «נסו שוב» opens the card", async () => {
    me.error = new Error("network");
    render(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <QrCardPage />
      </NextIntlClientProvider>,
    );
    const again = await screen.findByTestId("qr-card-load-error-retry");
    expect(replace).not.toHaveBeenCalled();
    me.error = null;
    fireEvent.click(again);
    expect(await screen.findByTestId("print-kit-a6")).toBeTruthy();
  });

  it("a refusal goes back to the dashboard", async () => {
    me.error = { response: { status: 403 } };
    render(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <QrCardPage />
      </NextIntlClientProvider>,
    );
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/producer/dashboard"));
  });

  it("opens on the A6 card, its button pressed", async () => {
    await renderPage();
    expect(screen.getByTestId("print-kit-format-a6").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("print-kit-format-poster").getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("print-kit-hint").textContent).toBe(he.qr_card.hints.a6);
    expect(screen.queryByTestId("print-kit-poster")).toBeNull();
  });

  it("the sticker sheet carries 12 stickers, each with the business name", async () => {
    await renderPage();
    pick("sticker");
    const items = screen.getAllByTestId("print-kit-sticker-item");
    expect(items).toHaveLength(12);
    for (const el of items) expect(el.textContent).toContain(producer.name);
    expect(screen.queryByTestId("print-kit-a6")).toBeNull();
    expect(screen.getByTestId("print-kit-hint").textContent).toBe(he.qr_card.hints.sticker);
  });

  it("the table sign turns only its top half upside down", async () => {
    await renderPage();
    pick("table");
    expect(screen.getByTestId("print-kit-table-top").className).toContain("rotate-180");
    expect(screen.getByTestId("print-kit-table-bottom").className).not.toContain("rotate-180");
    expect(screen.getByTestId("print-kit-hint").textContent).toBe(he.qr_card.hints.table);
  });

  it("the poster carries its extra line and the A4 page rule", async () => {
    await renderPage();
    pick("poster");
    const poster = screen.getByTestId("print-kit-poster");
    expect(poster.textContent).toContain(he.qr_card.poster_line);
    const printRule = () =>
      [...document.querySelectorAll("style")].map((el) => el.textContent).find((t) => t.includes("@media print")) ?? "";
    expect(printRule()).toContain("size: A4");
    // A6 keeps the browser's own page setup: no A4 rule once it is picked again.
    pick("a6");
    expect(printRule()).not.toContain("size: A4");
    expect(printRule()).toContain("padding-bottom: 0");
  });

  it("no printed layout holds a link (print CSS would print its href)", async () => {
    await renderPage();
    for (const f of ["a6", "poster", "table", "sticker"]) {
      pick(f);
      const article = screen.getByTestId(`print-kit-${f}`);
      expect(article.tagName).toBe("ARTICLE");
      expect(within(article).queryAllByRole("link")).toHaveLength(0);
    }
  });

  it("draws the code once the SVG resolves", async () => {
    await renderPage();
    await waitFor(() =>
      expect(screen.getByTestId("business-qr-print-code").querySelector("svg")).not.toBeNull(),
    );
  });
  // MEH-4298: every format carries the Mehamakor mark beside the domain and
  // the code in its brand frame; the card and the poster get the top bar.
  it.each([
    ["a6", 1, 1, 1, 0],
    ["poster", 1, 1, 1, 0],
    ["table", 2, 0, 2, 0],
    ["sticker", 0, 0, 0, 12],
  ])("%s carries the brand: %i mark(s), %i top bar(s), %i framed code(s), %i green ring(s)", async (format, marks, bars, frames, rings) => {
    await renderPage();
    pick(format);
    const sheet = screen.getByTestId(`print-kit-${format}`);
    expect(sheet.querySelectorAll("[data-seed-mark]")).toHaveLength(marks);
    expect(sheet.querySelectorAll('[data-testid="print-kit-topbar"]')).toHaveLength(bars);
    expect(sheet.querySelectorAll(".print-kit-frame")).toHaveLength(frames);
    const ringed = [...sheet.querySelectorAll('[data-testid="print-kit-sticker-item"]')].filter((el) =>
      el.className.split(/\s+/).includes("border-primary"),
    );
    expect(ringed).toHaveLength(rings);
  });
});

// MEH-4386: a business that takes site orders prints «סרקו להזמנה» on every
// layout; one that does not keeps «סרקו לחנות שלנו במהמקור». Discrimination:
// drop the `cta_orders` swap in the page → the orders case goes red; swap for
// every business → the no-orders case goes red.
describe("print kit — the CTA follows site orders (MEH-4386)", () => {
  beforeEach(() => {
    delete producer.takes_site_orders;
  });

  it("a business that takes site orders prints «סרקו להזמנה» on the A6 card and the poster", async () => {
    producer.takes_site_orders = true;
    await renderPage();
    const card = screen.getByTestId("print-kit-a6");
    expect(card.textContent).toContain(he.qr_card.cta_orders);
    expect(card.textContent).not.toContain(he.qr_card.cta);
    pick("poster");
    expect(screen.getByTestId("print-kit-poster").textContent).toContain(he.qr_card.cta_orders);
  });

  it("a business without site orders keeps «סרקו לחנות שלנו במהמקור»", async () => {
    await renderPage();
    const card = screen.getByTestId("print-kit-a6");
    expect(card.textContent).toContain(he.qr_card.cta);
    expect(card.textContent).not.toContain(he.qr_card.cta_orders);
  });
});

// Sweep 24/12 (#21): the print screen had no print button, so a phone user had
// to find «print» in the browser menu.
describe("print kit — printing from the screen", () => {
  it("cannot print before the code is drawn; the back link names «שיתוף»", async () => {
    qr.never = true;
    await renderPage();
    expect(screen.getByTestId("print-kit-print")).toBeDisabled();
    expect(screen.getByRole("link", { name: he.qr_card.back }).getAttribute("href")).toBe("/producer/dashboard/share");
    qr.never = false;
  });

  it("«הדפסה» opens the print dialog once the code is drawn, and stays off the paper", async () => {
    const print = vi.fn();
    vi.stubGlobal("print", print);
    await renderPage();
    const button = screen.getByTestId("print-kit-print");
    expect(button.textContent).toContain(he.dashboard.producer.orders.day.print);
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    expect(print).toHaveBeenCalledTimes(1);
    expect(button.matches(".print\\:hidden *")).toBe(true);
    vi.unstubAllGlobals();
  });
});
