/**
 * A page is kept alive when the visitor leaves it (cacheComponents, React
 * Activity), so a form that was sent came back as its old «sent» message, with
 * no field to type in. Each form below is sent, left and shown again: the form
 * is back. A form that was only half filled comes back with what was typed.
 * `Activity` is React's own, the one Next wraps a kept route in.
 */
import { Activity } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import ForgotPasswordClient from "@/app/[locale]/forgot-password/ForgotPasswordClient";
import ResetPasswordClient from "@/app/[locale]/reset-password/ResetPasswordClient";
import ContactClient from "@/app/[locale]/contact/ContactClient";
import RecommendClient from "@/app/[locale]/recommend/RecommendClient";
import OwnBusinessRequestClient from "@/app/[locale]/recommend/OwnBusinessRequestClient";
import ReportButton from "@/components/ReportButton";
import api from "@/lib/api";
import { carryEmail } from "@/lib/carried-email";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams("token=t0"),
  usePathname: () => "/",
}));
vi.mock("next-intl", () => ({
  useLocale: () => "he",
  useTranslations: (scope) => {
    const t = (key) => (scope ? `${scope}.${key}` : key);
    t.rich = t;
    t.raw = t;
    t.has = () => true;
    return t;
  },
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children }) => <span>{children}</span>,
  useRouter: () => ({ push }),
  usePathname: () => "/",
}));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/auth-context", () => {
  const user = { id: 7, name: "דנה", email: "dana@example.com", role: "user" };
  return {
    useAuth: () => ({ user, loading: false }),
    useOptionalAuth: () => ({ user, loading: false }),
  };
});
vi.mock("@/components/PasswordInput", () => ({
  default: ({ value, onChange }) => (
    <input aria-label="new-password" value={value} onChange={onChange} />
  ),
}));
vi.mock("@/components/CitySearch", () => ({
  default: ({ value, onChange }) => (
    <input aria-label="town" value={value} onChange={(e) => onChange(e.target.value, { known: true })} />
  ),
}));
vi.mock("@/app/[locale]/share/ShareClient", () => ({ default: () => null }));
vi.mock("@/components/BusinessCtaLink", () => ({ default: () => null }));

const type = (el, value) => fireEvent.change(el, { target: { value } });
const messageField = () => screen.queryByLabelText(/contact\.field_message_label/);
const submit = (el) => fireEvent.submit(el.form);
/** Sends the form and waits until its «sent» message stands in its place. */
const send = async (field) => {
  submit(field());
  await waitFor(() => expect(field()).toBeNull());
};

const FORMS = [
  {
    name: "/forgot-password",
    Form: ForgotPasswordClient,
    field: () => screen.queryByTestId("forgot-email"),
    fill: () => type(screen.getByTestId("forgot-email"), "typo@example.com"),
  },
  {
    name: "/reset-password",
    Form: ResetPasswordClient,
    field: () => screen.queryByLabelText("new-password"),
    fill: () => {
      type(screen.getByLabelText("new-password"), "Abcdef12345!");
      const confirm = screen.getByPlaceholderText(/confirm_placeholder/);
      type(confirm, "Abcdef12345!");
    },
  },
  {
    name: "/contact",
    Form: ContactClient,
    field: messageField,
    fill: () => type(messageField(), "שלום"),
  },
  {
    name: "/recommend",
    Form: RecommendClient,
    field: () => screen.queryByLabelText(/recommend\.field_name_label/),
    fill: () => {
      type(screen.getByLabelText(/recommend\.field_name_label/), "המאפייה של רותי");
      type(screen.getByLabelText("town"), "חיפה");
      type(screen.getByLabelText(/recommend\.field_phone_label/), "0521234567");
    },
  },
  {
    name: "/recommend?mine=1",
    Form: OwnBusinessRequestClient,
    field: () => screen.queryByLabelText(/recommend\.field_name_label/),
    fill: () => {
      type(screen.getByLabelText(/recommend\.field_name_label/), "המאפייה של רותי");
      type(screen.getByLabelText(/recommend\.own\.field_phone_label/), "0521234567");
    },
  },
];

describe("a sent form is a form again after leaving the page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.post.mockResolvedValue({ data: {} });
    api.get.mockResolvedValue({ data: {} });
  });
  afterEach(() => vi.useRealTimers());

  const page = (Form, mode) => <Activity mode={mode}><Form /></Activity>;
  const hideAndShow = async (view, Form) => {
    view.rerender(page(Form, "hidden"));
    view.rerender(page(Form, "visible"));
    await screen.findAllByRole("textbox");
  };

  it.each(FORMS)("$name: sent, left, shown again", async ({ Form, field, fill }) => {
    const view = render(page(Form, "visible"));
    fill();
    // Control: the message replaces the form while she is there.
    await send(field);
    // /reset-password also asks on arrival whether its link still works.
    expect(api.post.mock.calls.filter(([url]) => !url.endsWith("/check"))).toHaveLength(1);

    await hideAndShow(view, Form);
    expect(field()).not.toBeNull();
    expect(field()).toBeVisible();
    expect(field().value).toBe("");
  });

  it.each(FORMS)("$name: left half way, the text is still there", async ({ Form, field, fill }) => {
    const view = render(page(Form, "visible"));
    fill();
    const typed = field().value;
    expect(typed).not.toBe("");
    await hideAndShow(view, Form);
    expect(field().value).toBe(typed);
  });

  it("/contact: a second message that failed keeps its error after leaving", async () => {
    const view = render(page(ContactClient, "visible"));
    const write = () => type(messageField(), "שלום");
    write();
    await send(messageField);
    fireEvent.click(screen.getByText("contact.success_send_another"));
    write();
    api.post.mockRejectedValueOnce(new Error("offline"));
    submit(messageField());
    expect(await screen.findByText("contact.error_default")).toBeVisible();
    await hideAndShow(view, ContactClient);
    expect(screen.getByText("contact.error_default")).toBeVisible();
    expect(messageField().value).toBe("שלום");
  });

  it("/contact?topic=: the address's topic is picked again next time", async () => {
    window.history.replaceState(null, "", "/contact?topic=business");
    const view = render(page(ContactClient, "visible"));
    expect(screen.getByTestId("contact-topic").value).toBe("business");
    type(messageField(), "שלום");
    await send(messageField);
    await hideAndShow(view, ContactClient);
    expect(screen.getByTestId("contact-topic").value).toBe("business");
    window.history.replaceState(null, "", "/");
  });

  it("/reset-password: leaving inside the 2 seconds is not pulled to /login", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const view = render(page(ResetPasswordClient, "visible"));
    const { fill, field } = FORMS[1];
    fill();
    await send(field);
    await hideAndShow(view, ResetPasswordClient);
    act(() => vi.advanceTimersByTime(3000));
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByLabelText("new-password").value).toBe("");
    expect(screen.getByPlaceholderText(/confirm_placeholder/).value).toBe("");
  });

  it("a report closed without its button opens on an empty form next time", async () => {
    render(<ReportButton producerId="p1" />);
    const open = () => fireEvent.click(screen.getByText("report.trigger"));
    const words = () => screen.getByLabelText(/report.details_label/);
    open();
    fireEvent.click(await screen.findByLabelText("report.category_other"));
    type(words(), "מחיר שגוי");
    submit(words());
    expect(await screen.findByText("report.success_title")).toBeVisible();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByText("report.success_title")).toBeNull();
    open();
    await screen.findByRole("dialog");
    expect(words().value).toBe("");
  });
});

describe("/forgot-password opens with the address typed on the sign-in page (MEH-4467)", () => {
  it("fills the carried address, also on coming back with another one", () => {
    carryEmail(" dana@example.com ");
    const page = (mode) => <Activity mode={mode}><ForgotPasswordClient /></Activity>;
    const { rerender } = render(page("visible"));
    expect(screen.getByTestId("forgot-email").value).toBe("dana@example.com");
    rerender(page("hidden"));
    carryEmail("ruti@example.com");
    rerender(page("visible"));
    expect(screen.getByTestId("forgot-email").value).toBe("ruti@example.com");
  });

  it("starts empty when nothing was typed there", () => {
    render(<ForgotPasswordClient />);
    expect(screen.getByTestId("forgot-email").value).toBe("");
  });
});
