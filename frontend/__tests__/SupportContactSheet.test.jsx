import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import { useState } from "react";
import { expectBackCloses, standOnPage } from "./helpers/phone-back";

/**
 * MEH-3720 — one «צרו קשר» pattern: the dashboard sheet offers the
 * assistant · guides · WhatsApp · email · form in that order, the welcome card opens that sheet, and /contact
 * carries the same WhatsApp row above its email row.
 */

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...p }) => <a href={href} {...p}>{children}</a>,
}));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn() } }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/contact",
}));

const support = vi.hoisted(() => ({ NEXT_PUBLIC_SUPPORT_PHONE: /** @type {string | undefined} */ ("972501112233") }));
vi.mock("@/lib/env", async (orig) => ({ ...(await orig()), env: support }));

const { openAssistant } = vi.hoisted(() => ({ openAssistant: vi.fn() }));
vi.mock("@/lib/owner-page-updated", async (orig) => ({ ...(await orig()), openOwnerAssistant: openAssistant }));

import SupportContactSheet from "@/components/SupportContactSheet";
import OwnerWelcomeCard from "@/components/producer/OwnerWelcomeCard";
import ContactClient from "@/app/[locale]/contact/ContactClient";

const wrap = (ui) => render(<NextIntlClientProvider locale="he" messages={he}>{ui}</NextIntlClientProvider>);

describe("SupportContactSheet (MEH-3720)", () => {
  it("lists the guides, WhatsApp, email, form — in that order — and the form row opens /contact?topic=business", () => {
    wrap(<SupportContactSheet onClose={() => {}} />);
    const sheet = screen.getByTestId("support-contact-sheet");
    const rows = within(sheet).getAllByRole("link");
    expect(rows.map((r) => r.dataset.testid)).toEqual(["support-guides", "support-whatsapp", "support-email", "support-form"]);
    expect(rows[0]).toHaveAttribute("href", "/about/for-businesses/guides");
    expect(rows[1].getAttribute("href")).toMatch(/^https:\/\/wa\.me\//);
    expect(rows[2].getAttribute("href")).toBe("mailto:contact@mehamakor.co.il");
    expect(rows[3]).toHaveAttribute("href", "/contact?topic=business");
    expect(rows[3]).toHaveTextContent("טופס פנייה");
    expect(screen.queryByTestId("support-assistant")).toBeNull(); // no assistant on this page
  });

  it("the assistant is the first row; a tap closes the sheet and opens it", async () => {
    const onClose = vi.fn();
    wrap(<SupportContactSheet canAsk onClose={onClose} />);
    const row = screen.getByTestId("support-assistant");
    expect(row.compareDocumentPosition(screen.getByTestId("support-guides")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(row);
    expect(onClose).toHaveBeenCalledOnce();
    await waitFor(() => expect(openAssistant).toHaveBeenCalledOnce());
  });

  it("«סגרו» calls onClose", () => {
    const onClose = vi.fn();
    wrap(<SupportContactSheet onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("Escape calls onClose", () => {
    const onClose = vi.fn();
    wrap(<SupportContactSheet onClose={onClose} />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("OwnerWelcomeCard question line (MEH-3720)", () => {
  it("opens the support sheet instead of linking straight to wa.me", () => {
    const onSupport = vi.fn();
    wrap(<OwnerWelcomeCard onClose={() => {}} onSupport={onSupport} />);
    const line = screen.getByTestId("owner-welcome-support");
    expect(line.tagName).toBe("BUTTON");
    fireEvent.click(line);
    expect(onSupport).toHaveBeenCalledOnce();
  });
});

describe("/contact WhatsApp row (MEH-3720)", () => {
  it("shows WhatsApp before the email address, with the same copy as the sheet", () => {
    wrap(<ContactClient />);
    const wa = screen.getByTestId("contact-whatsapp");
    expect(wa).toHaveTextContent(he.contact.whatsapp_label);
    expect(wa.getAttribute("href")).toMatch(/^https:\/\/wa\.me\//);
    const mail = screen.getAllByRole("link").find((a) => a.getAttribute("href") === "mailto:contact@mehamakor.co.il");
    expect(wa.compareDocumentPosition(mail) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("no support number configured (MEH-4467)", () => {
  beforeEach(() => { support.NEXT_PUBLIC_SUPPORT_PHONE = undefined; });
  afterEach(() => { support.NEXT_PUBLIC_SUPPORT_PHONE = "972501112233"; });

  it("the sheet has no WhatsApp row, and the other ways stay", () => {
    wrap(<SupportContactSheet onClose={() => {}} />);
    const rows = within(screen.getByTestId("support-contact-sheet")).getAllByRole("link");
    expect(rows.map((r) => r.dataset.testid)).toEqual(["support-guides", "support-email", "support-form"]);
  });

  it("/contact has no WhatsApp line, and the email stays", () => {
    wrap(<ContactClient />);
    expect(screen.queryByTestId("contact-whatsapp")).toBeNull();
    expect(screen.queryByText(he.contact.whatsapp_hours)).toBeNull();
    expect(screen.getAllByRole("link").map((a) => a.getAttribute("href"))).toContain("mailto:contact@mehamakor.co.il");
  });
});

describe("/contact and the sheet name WhatsApp the same way (MEH-3720)", () => {
  it.each(["whatsapp_label", "whatsapp_hours"])("contact.%s equals the sheet's", (key) => {
    expect(he.contact[key]).toBe(he.dashboard.producer.status.support[key]);
  });
});

describe("the dashboard help row promises the same reply time as /contact", () => {
  // Reads the message catalog, not source: the promise lives only in copy.
  // Every "N ימי עסקים" in a string, so a second, different number is caught too.
  const days = (s) => [...s.matchAll(/(\d+)\s*ימי עסקים/g)].map((m) => m[1]);
  it("any reply time on the row is the one /contact names", () => {
    const contact = days(he.contact.response_sla);
    expect(contact).toHaveLength(1);
    // MEH-3767 dropped the row's body line; whatever line of the row still names
    // a reply time must name the same one.
    for (const line of Object.values(he.dashboard.producer.help_row)) {
      for (const n of days(line)) expect(n).toBe(contact[0]);
    }
  });
});

describe("the phone's Back (MEH-4467)", () => {
  function Host() {
    const [open, setOpen] = useState(true);
    return open ? <SupportContactSheet onClose={() => setOpen(false)} /> : null;
  }

  it("closes the sheet and stays on the page", async () => {
    standOnPage();
    wrap(<Host />);
    await expectBackCloses(() => screen.queryByTestId("support-contact-sheet") !== null);
  });
});
