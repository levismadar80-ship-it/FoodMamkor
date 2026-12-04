// MEH-4273: one hand-over panel on the admin edit page, «הקישור לשיוך החשבון».
// It picks the mechanism by state — the matrix below is state × (closed/open):
//   draft, no owner (false / null) → the /c/ claim panel, one button
//   draft, has owner               → «יש בעלים», no button, nothing minted
//   approved / hidden, no invite   → one button that opens the consent form
//   approved, invite pending       → the same button mints a new link (resend)
//   approved, owner connected      → «יש בעלים: …», no button
//   any other status               → nothing
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import AccountLinkPanel from "@/components/admin/AccountLinkPanel";

vi.mock("@/lib/api", () => ({ default: { post: vi.fn(), delete: vi.fn() } }));

const LABEL = he.admin.producers.account_link.label;
const LINK = { url: "https://example.test/c/tok", expires_at: "2026-12-18T10:00:00Z" };
const INVITE = {
  invite_url: "https://example.test/owner-invite/tok",
  email: null,
  name: "דנה כהן",
  sent_at: "2026-12-04T10:00:00Z",
  expires_at: "2026-12-11T10:00:00Z",
};

function show(producer) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <AccountLinkPanel producerId="p-1" producer={producer} onChanged={() => {}} />
    </NextIntlClientProvider>,
  );
}

describe("AccountLinkPanel (MEH-4273)", () => {
  beforeEach(() => {
    api.post.mockReset();
    api.delete.mockReset();
  });

  it.each([false, null])("ownerless draft (has_owner=%s): one button mints the /c/ link", async (hasOwner) => {
    api.post.mockResolvedValue({ data: LINK });
    show({ id: "p-1", status: "draft", has_owner: hasOwner });
    expect(screen.getByTestId("claim-link-panel")).toHaveTextContent(LABEL);
    expect(screen.queryByTestId("owner-invite-panel")).toBeNull();
    const button = screen.getByTestId("claim-link-create");
    expect(button).toHaveTextContent(LABEL);
    fireEvent.click(button);
    await waitFor(() => expect(screen.getByTestId("claim-link-url")).toHaveValue(LINK.url));
    expect(api.post).toHaveBeenCalledWith("/admin/producers/p-1/claim-link");
  });

  it("draft with an owner: «יש בעלים», no button, nothing minted", () => {
    show({ id: "p-1", status: "draft", has_owner: true });
    expect(screen.getByTestId("account-link-has-owner")).toHaveTextContent(
      he.admin.producers.account_link.has_owner,
    );
    expect(screen.queryByRole("button")).toBeNull();
    expect(api.post).not.toHaveBeenCalled();
  });

  it.each(["approved", "inactive"])("%s page, no invite: the same button opens the consent form", (status) => {
    show({ id: "p-1", status, name: "מחלבה" });
    const panel = screen.getByTestId("owner-invite-panel");
    expect(panel).toHaveTextContent(LABEL);
    expect(screen.queryByTestId("claim-link-panel")).toBeNull();
    expect(screen.queryByTestId("owner-invite-form")).toBeNull();
    const button = screen.getByTestId("owner-invite-open");
    expect(button).toHaveTextContent(LABEL);
    fireEvent.click(button);
    expect(screen.getByTestId("owner-invite-form")).toBeInTheDocument();
    expect(screen.queryByTestId("owner-invite-open")).toBeNull();
    expect(api.post).not.toHaveBeenCalled();
  });

  it.each(["approved", "inactive"])("%s page with a pending invite: the one button mints a new link", async (status) => {
    api.post.mockResolvedValue({ data: INVITE });
    show({
      id: "p-1",
      status,
      name: "מחלבה",
      owner_invite_sent_at: INVITE.sent_at,
      owner_invite_expires_at: INVITE.expires_at,
      owner_invite_name: INVITE.name,
    });
    expect(screen.queryByTestId("owner-invite-open")).toBeNull();
    const button = screen.getByTestId("owner-invite-resend");
    expect(button).toHaveTextContent(LABEL);
    fireEvent.click(button);
    await waitFor(() =>
      expect(screen.getByTestId("owner-invite-url")).toHaveValue(INVITE.invite_url),
    );
    expect(api.post).toHaveBeenCalledWith("/admin/producers/p-1/owner-invite/resend");
    // No message to a business mentions how long a link is valid (Sapir 27/11).
    const text = decodeURIComponent(
      screen.getByTestId("owner-invite-whatsapp").getAttribute("href") || "",
    );
    expect(text).toContain(INVITE.invite_url);
    expect(text).not.toMatch(/תקף|תוקף|ימים/);
  });

  it("approved page with an owner: «יש בעלים», no hand-over button", () => {
    show({
      id: "p-1",
      status: "approved",
      name: "מחלבה",
      owner: { name: "דנה", email: "dana@example.com" },
      owner_invite_accepted_at: "2026-12-01T10:00:00Z",
    });
    expect(screen.getByTestId("owner-invite-connected")).toHaveTextContent("יש בעלים");
    expect(screen.queryByTestId("owner-invite-open")).toBeNull();
    expect(screen.queryByTestId("owner-invite-resend")).toBeNull();
  });

  it.each(["pending", "rejected"])("%s page: nothing to hand over", (status) => {
    const { container } = show({ id: "p-1", status });
    expect(container).toBeEmptyDOMElement();
  });
});
