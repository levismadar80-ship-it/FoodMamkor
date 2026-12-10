import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";
import OwnerUnsubscribeClient from "@/app/[locale]/unsubscribe/owner/OwnerUnsubscribeClient";

// Notifications audit 10/12/2026: the landing of every «להפסקת…» link in an
// owner email. The shared states (no token, 400, 429, network) are
// EmailLinkUnsubscribe's and tested in WeeklySummaryUnsubscribe.test.jsx;
// here: the endpoint, the per-category heading (the weekly one reuses the
// weekly landing's), the generic heading for an unknown kind, and the shared
// strings read from the weekly namespace. Rendered with the REAL he.json.

const post = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", () => ({ default: { post: (...a) => post(...a) } }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));

const t = he.owner_email_unsubscribe;
const tw = he.weekly_summary_unsubscribe;

function renderPage(token, kind) {
  return render(
    <NextIntlClientProvider locale="he" messages={he}>
      <OwnerUnsubscribeClient token={token} kind={kind} />
    </NextIntlClientProvider>,
  );
}

describe("owner email unsubscribe page", () => {
  beforeEach(() => {
    post.mockReset();
    window.history.replaceState(null, "", "/");
  });

  it.each([
    ["tips", t.title_tips],
    ["info_reminders", t.title_info_reminders],
    ["customer_activity", t.title_customer_activity],
    ["summaries", tw.success_title],
  ])("%s → posts the token to the owner endpoint and names that category", async (kind, title) => {
    post.mockResolvedValue({ data: {} });
    renderPage("tok-1", kind);
    await waitFor(() => expect(screen.getByRole("heading", { name: title })).toBeTruthy());
    expect(post).toHaveBeenCalledWith("/owner-emails/unsubscribe", { token: "tok-1" });
    expect(screen.getByText(t.success_body)).toBeTruthy();
    expect(screen.getByRole("link", { name: tw.cta_home }).getAttribute("href")).toBe("/");
  });

  it("an unknown kind in the address → the generic heading, never a raw key", async () => {
    post.mockResolvedValue({ data: {} });
    renderPage("tok-2", "whatever");
    await waitFor(() => expect(screen.getByRole("heading", { name: t.success_title })).toBeTruthy());
  });

  it("no token → the invalid-link state, nothing posted", () => {
    renderPage("", "tips");
    expect(screen.getByRole("heading", { name: tw.error_title })).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
  });

  it("he and en carry the same keys", () => {
    expect(Object.keys(en.owner_email_unsubscribe).sort()).toEqual(Object.keys(t).sort());
  });
});
