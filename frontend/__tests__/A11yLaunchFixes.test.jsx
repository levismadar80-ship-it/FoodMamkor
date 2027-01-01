import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { render, screen, fireEvent, renderHook, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

/**
 * MEH-3191 — pre-launch accessibility fixes (IS 5568 / WCAG 2.1 AA audit,
 * 14/11). One case per finding, named after the screen it covers.
 */

const post = vi.fn(() => Promise.resolve({ data: {} }));
vi.mock("@/lib/api", () => ({ default: { post: (...a) => post(...a) } }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));

import EmailField from "@/components/ui/EmailField";
import ContactClient from "@/app/[locale]/contact/ContactClient";
import EmptyState from "@/components/ui/EmptyState";
import { dashboardTitle, useDashboardTitle } from "@/lib/use-dashboard-title";

const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

describe("/contact — our own Hebrew field errors, not the browser's bubbles", () => {
  const renderContact = () =>
    render(
      <NextIntlClientProvider locale="he" messages={he}>
        <ContactClient />
      </NextIntlClientProvider>,
    );

  it("an empty submit marks the three fields invalid, sends nothing, focuses the first", () => {
    renderContact();
    const form = document.getElementById("contact-message").closest("form");
    expect(form.noValidate).toBe(true);
    fireEvent.submit(form);
    for (const id of ["contact-name", "contact-email", "contact-message"]) {
      expect(document.getElementById(id).getAttribute("aria-invalid")).toBe("true");
    }
    expect(document.activeElement.id).toBe("contact-name");
    expect(post).not.toHaveBeenCalled();
    expect(screen.getAllByText(he.registration.signup.required)).toHaveLength(2);
    expect(screen.getByText(he.forms.missing.email)).toBeInTheDocument();
  });

  it("a malformed email gets the email-invalid message, tied to the field", () => {
    renderContact();
    fireEvent.change(document.getElementById("contact-name"), { target: { value: "דנה" } });
    fireEvent.change(document.getElementById("contact-email"), { target: { value: "dana@" } });
    fireEvent.change(document.getElementById("contact-message"), { target: { value: "שאלה" } });
    fireEvent.submit(document.getElementById("contact-message").closest("form"));
    const email = document.getElementById("contact-email");
    expect(email.getAttribute("aria-invalid")).toBe("true");
    const described = email.getAttribute("aria-describedby");
    expect(described).toBeTruthy();
    expect(described.split(" ").map((id) => document.getElementById(id)?.textContent).join(" ")).toContain(
      he.forms.missing.email_invalid,
    );
    expect(post).not.toHaveBeenCalled();
  });

  it("editing a field clears its own error (no stale aria-invalid)", () => {
    renderContact();
    fireEvent.submit(document.getElementById("contact-message").closest("form"));
    const name = document.getElementById("contact-name");
    expect(name.getAttribute("aria-invalid")).toBe("true");
    fireEvent.change(name, { target: { value: "דנה" } });
    expect(name.getAttribute("aria-invalid")).not.toBe("true");
    // the other fields keep theirs until edited
    expect(document.getElementById("contact-email").getAttribute("aria-invalid")).toBe("true");
  });
});

describe("/login — the field error is linked to its field", () => {
  const src = read("app/[locale]/login/LoginClient.jsx");
  it("the email is the shared field, which ties its own error to itself", () => {
    expect(src).toMatch(/<EmailField[^>]*id="login-email"/);
    render(
      <NextIntlClientProvider locale="he" messages={he}>
        <EmailField id="login-email" value="dana@" onChange={() => {}} invalid />
      </NextIntlClientProvider>,
    );
    expect(document.getElementById("login-email")).toHaveAccessibleDescription(he.forms.missing.email_invalid);
  });
  it("password field points at login-password-error, and that id exists", () => {
    expect(src).toMatch(/aria-describedby=\{[^}]*"login-password-error"/);
    expect(src).toContain('id="login-password-error"');
  });
});

describe("dashboard — each screen has its own title", () => {
  it("«<tab> | מהמקור» in Hebrew, Latin brand in English", () => {
    expect(dashboardTitle("עריכה", "he")).toBe("עריכה | מהמקור");
    expect(dashboardTitle("Edit", "en")).toBe("Edit | Mehamakor");
  });
  it("no active tab → null, so the page keeps its own title", () => {
    expect(dashboardTitle(null, "he")).toBeNull();
  });
  it("the hook sets the tab's title and restores the previous one when no tab is active", () => {
    document.title = "לוח בקרה | מהמקור";
    const { rerender } = renderHook(({ label, path }) => useDashboardTitle(label, "he", path), {
      initialProps: { label: "סקירה", path: "/producer/dashboard" },
    });
    expect(document.title).toBe("סקירה | מהמקור");
    rerender({ label: "כלים", path: "/producer/dashboard/tools" });
    expect(document.title).toBe("כלים | מהמקור");
    rerender({ label: null, path: "/producer/dashboard/somewhere" });
    expect(document.title).toBe("לוח בקרה | מהמקור");
  });

  // MEH-4467: nine tools shared «כלים | מהמקור», and every /admin screen had the
  // home page's title.
  it("a screen opened from a tab is named by its own h1, once the h1 is there", async () => {
    document.title = "לוח בקרה | מהמקור";
    const main = document.body.appendChild(document.createElement("main"));
    // The page she left stays mounted and hidden; its h1 is not this screen's.
    main.innerHTML = '<div style="display: none !important"><h1>המתכונים שלי</h1></div>';
    const { unmount } = renderHook(() =>
      useDashboardTitle("כלים", "he", "/producer/dashboard/share", 2, true),
    );
    expect(document.title).toBe("(2) כלים | מהמקור");
    const screen = main.appendChild(document.createElement("div"));
    screen.innerHTML = "<h1>שיתוף <button>i</button></h1>";
    await waitFor(() => expect(document.title).toBe("(2) שיתוף | מהמקור"));
    unmount();
    expect(document.title).toBe("לוח בקרה | מהמקור");
    main.remove();
  });

  it("the admin shell calls the hook", () => {
    expect(read("app/[locale]/admin/AdminLayoutClient.jsx")).toContain("useDashboardTitle(");
  });

  it("the dashboard shell calls the hook", () => {
    expect(read("app/[locale]/producer/dashboard/DashboardLayoutClient.jsx")).toContain("useDashboardTitle(");
  });
});

describe("EmptyState headingLevel — /group-buys empty state does not skip a level", () => {
  it("default stays h3 for every other caller", () => {
    render(<EmptyState title="ריק" />);
    expect(screen.getByRole("heading", { name: "ריק" }).tagName).toBe("H3");
  });
  it("headingLevel={2} renders an h2, and /group-buys passes it", () => {
    render(<EmptyState title="אין" headingLevel={2} />);
    expect(screen.getByRole("heading", { name: "אין" }).tagName).toBe("H2");
    expect(read("app/[locale]/group-buys/GroupBuysClient.jsx")).toMatch(/<EmptyState[^>]*headingLevel=\{2\}/);
  });
});

describe("static fixes", () => {
  it("business-page contact row: no role=listitem on links (it replaced the link role)", () => {
    expect(read("app/[locale]/producer/[id]/components/ContactCard.jsx")).not.toMatch(/role="listitem"/);
  });
  it("home category photo: alt=\"\" inside the already-named link", () => {
    const src = read("app/[locale]/home/HomeCategoryGrid.jsx");
    expect(src).toMatch(/data-testid="home-category-image"[\s\S]{0,80}alt=""/);
    expect(src).not.toContain("alt={card.name}");
  });
  // MEH-4161: the pill is opaque now (no glass), so the label's contrast no
  // longer depends on what scrolls under it. Every .nav-pill-glass rule must
  // keep an opaque background (no rgba/alpha that would let content through).
  it("bottom-nav pill: opaque background, so the label keeps 4.5:1 over any content", () => {
    const rules = [...read("app/globals.css").matchAll(/\.nav-pill-glass\s*\{([^}]*)\}/g)].map((m) => m[1]);
    expect(rules.length).toBeGreaterThanOrEqual(1);
    for (const body of rules) {
      expect(body).toMatch(/background:\s*theme\("colors\.surface-floating"\)/);
      expect(body).not.toMatch(/rgba|hsla|\/\s*0?\.\d/);
    }
  });
  it("dashboard group-buy description textarea has a label", () => {
    const src = read("app/[locale]/producer/dashboard/group-buys/page.js");
    expect(src).toContain('htmlFor="group-buy-description"');
    expect(src).toContain('id="group-buy-description"');
  });
});
