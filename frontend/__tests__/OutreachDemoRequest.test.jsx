/**
 * The "sample page on request" pieces of /admin/outreach: the badge on a lead
 * the business sent itself, the matching draft, and the button that opens
 * WhatsApp with a fresh /v/ link (components/admin/OutreachDemoRequest.jsx).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import { DemoDraftCell, SelfRequestBadge } from "@/components/admin/OutreachDemoRequest";

vi.mock("@/lib/api", () => ({ default: { post: vi.fn() } }));
// ui/Button reads its loading aria-label through next-intl (MEH-3158).
vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));
vi.mock("@/lib/toast", () => ({
  showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

const t = (key, params) =>
  params ? `${key} ${Object.values(params).join(" ")}` : key;

const draft = { id: "11111111-1111-4111-8111-111111111111", name: "רותי אופה", status: "draft", sendable: true };

function lead(overrides = {}) {
  return {
    id: "lead-1",
    source: "self_request",
    status: "new",
    phone: "052-123-4567",
    website: null,
    matching_draft: draft,
    ...overrides,
  };
}

describe("SelfRequestBadge", () => {
  it("shows the badge and the business's site on a self-request", () => {
    render(<SelfRequestBadge lead={lead({ website: "https://ruti.example.com" })} t={t} />);
    expect(screen.getByTestId("self-request-badge-lead-1")).toHaveTextContent("outreach.demo.badge");
    expect(screen.getByRole("link", { name: "https://ruti.example.com" })).toHaveAttribute(
      "href",
      "https://ruti.example.com",
    );
  });

  it("shows the notes, each URL line as a link", () => {
    const notes = "ביקשו עמוד לדוגמה\nקישורים נוספים:\nhttps://facebook.com/ruti\njavascript:alert(1)";
    render(<SelfRequestBadge lead={lead({ notes })} t={t} />);
    expect(screen.getByRole("link", { name: "https://facebook.com/ruti" })).toHaveAttribute(
      "href",
      "https://facebook.com/ruti",
    );
    // Only http(s) lines become links.
    expect(screen.queryByRole("link", { name: "javascript:alert(1)" })).toBeNull();
    expect(screen.getByText("javascript:alert(1)")).toBeInTheDocument();
  });

  it("renders nothing on a community lead", () => {
    const { container } = render(<SelfRequestBadge lead={lead({ source: "community" })} t={t} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("DemoDraftCell", () => {
  let fakeWin;
  beforeEach(() => {
    vi.clearAllMocks();
    fakeWin = { opener: "x", location: { href: "" }, close: vi.fn() };
    vi.spyOn(window, "open").mockReturnValue(fakeWin);
  });

  it("names the matching draft and links to its edit page", () => {
    render(<DemoDraftCell lead={lead()} t={t} onSent={vi.fn()} />);
    expect(screen.getByRole("link", { name: "רותי אופה" })).toHaveAttribute(
      "href",
      `/admin/producers/${draft.id}/edit`,
    );
  });

  it("send: mints the /v/ link, opens wa.me with it, marks a new lead contacted", async () => {
    api.post.mockResolvedValue({ data: { url: "https://mehamakor.co.il/v/abc123" } });
    const onSent = vi.fn();
    render(<DemoDraftCell lead={lead()} t={t} onSent={onSent} />);
    fireEvent.click(screen.getByTestId("send-demo-lead-1"));
    // The tab is opened inside the click, before the request resolves (Safari).
    expect(window.open).toHaveBeenCalledWith("", "_blank");
    expect(fakeWin.opener).toBeNull();
    await waitFor(() => expect(onSent).toHaveBeenCalledWith("lead-1"));
    expect(api.post).toHaveBeenCalledWith(`/admin/producers/${draft.id}/preview-link`);
    const href = new URL(fakeWin.location.href);
    expect(href.origin + href.pathname).toBe("https://wa.me/972521234567");
    expect(href.searchParams.get("text")).toContain("https://mehamakor.co.il/v/abc123");
  });

  it("send on a lead already contacted does not change its status", async () => {
    api.post.mockResolvedValue({ data: { url: "https://mehamakor.co.il/v/abc123" } });
    const onSent = vi.fn();
    render(<DemoDraftCell lead={lead({ status: "contacted" })} t={t} onSent={onSent} />);
    fireEvent.click(screen.getByTestId("send-demo-lead-1"));
    await waitFor(() => expect(fakeWin.location.href).toContain("wa.me"));
    expect(onSent).not.toHaveBeenCalled();
  });

  it("a failed mint closes the tab, shows an error and leaves the status", async () => {
    api.post.mockRejectedValue(new Error("409"));
    const onSent = vi.fn();
    render(<DemoDraftCell lead={lead()} t={t} onSent={onSent} />);
    fireEvent.click(screen.getByTestId("send-demo-lead-1"));
    await waitFor(() => expect(showToast.error).toHaveBeenCalledWith("outreach.toasts.prefill_failed"));
    expect(fakeWin.close).toHaveBeenCalled();
    expect(onSent).not.toHaveBeenCalled();
  });

  it("no phone → the draft is named but there is no send button", () => {
    render(<DemoDraftCell lead={lead({ phone: null })} t={t} onSent={vi.fn()} />);
    expect(screen.getByTestId("matching-draft-lead-1")).toBeInTheDocument();
    expect(screen.queryByTestId("send-demo-lead-1")).toBeNull();
  });

  it("a live or owned page is named but gets no send button (its /v/ mint would 409)", () => {
    const live = { ...draft, status: "approved", sendable: false };
    render(<DemoDraftCell lead={lead({ matching_draft: live })} t={t} onSent={vi.fn()} />);
    expect(screen.getByRole("link", { name: "רותי אופה" })).toBeInTheDocument();
    expect(screen.queryByTestId("send-demo-lead-1")).toBeNull();
  });

  it("a landline (no WhatsApp) gets no send button", () => {
    render(<DemoDraftCell lead={lead({ phone: "03-6123456" })} t={t} onSent={vi.fn()} />);
    expect(screen.queryByTestId("send-demo-lead-1")).toBeNull();
  });

  it("a blocked tab mints nothing and shows the error", async () => {
    window.open.mockReturnValue(null);
    const onSent = vi.fn();
    render(<DemoDraftCell lead={lead()} t={t} onSent={onSent} />);
    fireEvent.click(screen.getByTestId("send-demo-lead-1"));
    await waitFor(() => expect(showToast.error).toHaveBeenCalledWith("outreach.toasts.prefill_failed"));
    expect(api.post).not.toHaveBeenCalled();
    expect(onSent).not.toHaveBeenCalled();
  });

  it("the button is busy while the link is minted (no second tab on a double click)", async () => {
    let resolve;
    api.post.mockReturnValue(new Promise((r) => { resolve = r; }));
    render(<DemoDraftCell lead={lead()} t={t} onSent={vi.fn()} />);
    const button = screen.getByTestId("send-demo-lead-1");
    fireEvent.click(button);
    await waitFor(() => expect(button).toBeDisabled());
    fireEvent.click(button);
    expect(window.open).toHaveBeenCalledTimes(1);
    resolve({ data: { url: "https://mehamakor.co.il/v/abc123" } });
    await waitFor(() => expect(button).not.toBeDisabled());
  });

  it("self-request with no draft yet says so", () => {
    render(<DemoDraftCell lead={lead({ matching_draft: null })} t={t} onSent={vi.fn()} />);
    expect(screen.getByTestId("no-draft-lead-1")).toHaveTextContent("outreach.demo.no_draft");
  });

  it("community lead with no draft renders nothing", () => {
    const { container } = render(
      <DemoDraftCell lead={lead({ source: "community", matching_draft: null })} t={t} onSent={vi.fn()} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("closed lead renders nothing, even with a draft", () => {
    const { container } = render(
      <DemoDraftCell lead={lead({ status: "registered" })} t={t} onSent={vi.fn()} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

// Spec 80 measures the phone, but only the links the staging data happens to draw:
// a lead with a site, a note link or a matching draft can be missing there (MEH-4467).
describe("every link on a lead has a finger-sized row", () => {
  it("the site, a note link and the matching draft", () => {
    const full = lead({ website: "https://ruti.example.com", notes: "https://facebook.com/ruti" });
    render(
      <>
        <SelfRequestBadge lead={full} t={t} />
        <DemoDraftCell lead={full} t={t} onSent={vi.fn()} />
      </>,
    );
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(3);
    for (const link of links) expect(link).toHaveClass("inline-flex", "min-h-touch");
  });
});
