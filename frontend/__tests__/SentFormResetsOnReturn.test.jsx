/**
 * A page is kept alive when the visitor leaves it (cacheComponents, React
 * Activity), so a form that was sent came back as its old «sent» message, with
 * no field to type in. Each form below is sent, left and shown again: the form
 * is back. A form that was only half filled comes back with what was typed.
 * `Activity` is React's own, the one Next wraps a kept route in.
 */
import { Activity } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import ForgotPasswordClient from "@/app/[locale]/forgot-password/ForgotPasswordClient";
import ResetPasswordClient from "@/app/[locale]/reset-password/ResetPasswordClient";
import ContactClient from "@/app/[locale]/contact/ContactClient";
import RecommendClient from "@/app/[locale]/recommend/RecommendClient";
import OwnBusinessRequestClient from "@/app/[locale]/recommend/OwnBusinessRequestClient";
import ReportButton from "@/components/ReportButton";
import api from "@/lib/api";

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
  Link: ({ children, href, prefetch, ...props }) => (
    <a href={typeof href === "string" ? href : "#"} {...props}>{children}</a>
  ),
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
    <input aria-label="city" value={value} onChange={(e) => onChange(e.target.value, { known: true })} />
  ),
}));
vi.mock("@/app/[locale]/share/ShareClient", () => ({ default: () => null }));
vi.mock("@/components/BusinessCtaLink", () => ({ default: () => null }));

const type = (el, value) => fireEvent.change(el, { target: { value } });
const submit = (el) => act(async () => { fireEvent.submit(el.closest("form")); });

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
      const confirm = [...document.querySelectorAll("input")].find((i) => i.getAttribute("aria-label") !== "new-password");
      type(confirm, "Abcdef12345!");
    },
  },
  {
    name: "/contact",
    Form: ContactClient,
    field: () => document.getElementById("contact-message"),
    fill: () => type(document.getElementById("contact-message"), "שלום"),
  },
  {
    name: "/recommend",
    Form: RecommendClient,
    field: () => screen.queryByLabelText(/recommend\.field_name_label/),
    fill: () => {
      type(screen.getByLabelText(/recommend\.field_name_label/), "המאפייה של רותי");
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

  it.each(FORMS)("$name: sent, left, shown again", async ({ Form, field, fill }) => {
    const view = render(page(Form, "visible"));
    fill();
    await submit(field());
    expect(api.post).toHaveBeenCalledTimes(1);
    // Control: the message replaced the form, and stays while she is there.
    expect(field()).toBeNull();

    await act(async () => view.rerender(page(Form, "hidden")));
    await act(async () => view.rerender(page(Form, "visible")));
    expect(field()).not.toBeNull();
    expect(field()).toBeVisible();
    expect(field().value).toBe("");
  });

  it.each(FORMS)("$name: left half way, the text is still there", async ({ Form, field, fill }) => {
    const view = render(page(Form, "visible"));
    fill();
    const typed = field().value;
    expect(typed).not.toBe("");
    await act(async () => view.rerender(page(Form, "hidden")));
    await act(async () => view.rerender(page(Form, "visible")));
    expect(field().value).toBe(typed);
  });

  it("a report closed without its button opens on an empty form next time", async () => {
    render(<ReportButton producerId="p1" />);
    const open = () => fireEvent.click(screen.getByText("report.trigger"));
    open();
    type(screen.getByRole("textbox"), "מחיר שגוי");
    await submit(screen.getByRole("textbox"));
    expect(screen.getByText("report.success_title")).toBeVisible();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByText("report.success_title")).toBeNull();
    open();
    expect(screen.getByRole("textbox").value).toBe("");
  });
});
