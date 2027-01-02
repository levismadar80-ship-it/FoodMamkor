// MEH-3914: a business with no English address answers approve with 422
// `slug_required` and a suggestion. The admin sees it in a dialog, may edit
// it, and the approve is sent again with `?slug=`.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ProducersPageWrapper from "@/app/[locale]/admin/producers/page";
import { FreshSwr } from "./helpers/fresh-swr";

// MEH-4467: the list reads through useUserApi, which waits for a signed-in user.
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: { id: "admin-1", role: "admin" }, loading: false }),
}));

const ROW = { id: 7, name: "סנדרה פרו", city: "עמיקם", status: "pending", slug: null, ambassador: false, categories: [] };

const apiMock = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(() => Promise.resolve({ data: {} })),
  delete: vi.fn(() => Promise.resolve({})),
}));
vi.mock("@/lib/api", () => ({ default: apiMock }));
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("@/lib/toast", () => ({ showToast: toastMock }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("next/link", () => ({
  default: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
// REUSES: __tests__/AdminApproveWithoutLicense.test.jsx — the explicit icon list.
vi.mock("@phosphor-icons/react", async (importOriginal) => {
  const I = (p) => <span {...p} />;
  return {
  ...(await importOriginal()),
    CaretDown: I, CaretRight: I, Check: I, CheckCircle: I, WarningCircle: I, ClipboardText: I, Cow: I,
    DotsThreeVertical: I, DownloadSimple: I, Leaf: I, Star: I, Package: I, Seal: I, StarOfDavid: I, Truck: I, Warning: I,
  };
});
vi.mock("@/components/StoryCardCanvas", () => ({ default: () => null }));
vi.mock("next-intl", () => ({
  useTranslations: (scope) => (key) =>
    ({ "admin.producers.table.actions.approve_short": "אשרי" })[scope ? `${scope}.${key}` : key] ??
    (scope ? `${scope}.${key}` : key),
}));

const URL = "/admin/producers/7/approve";
const approveCalls = () => apiMock.post.mock.calls.filter(([u]) => u === URL);
const SLUG_REQUIRED = {
  response: { status: 422, data: { detail: { code: "slug_required", message: "x", suggested: "sndra-pro" } } },
};

async function clickApprove() {
  apiMock.get.mockImplementation((url) =>
    Promise.resolve({ data: url === "/admin/producers" ? [ROW] : [] }),
  );
  render(<ProducersPageWrapper />, { wrapper: FreshSwr });
  await screen.findByText(ROW.name);
  fireEvent.click(screen.getByRole("button", { name: "אשרי" }));
}

describe("approve asks for the English address (MEH-3914)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiMock.post.mockImplementation((url, _body, config) =>
      url === URL && !config?.params?.slug ? Promise.reject(SLUG_REQUIRED) : Promise.resolve({ data: {} }),
    );
  });

  it("shows the suggestion and sends nothing more until the admin confirms", async () => {
    await clickApprove();
    const input = await screen.findByTestId("slug-confirm-input");
    expect(input.value).toBe("sndra-pro");
    expect(approveCalls()).toHaveLength(1);
    expect(toastMock.success).not.toHaveBeenCalled();
  });

  it("sends the edited address, normalised, and closes on success", async () => {
    await clickApprove();
    const input = await screen.findByTestId("slug-confirm-input");
    fireEvent.change(input, { target: { value: "Sandra Perot" } });
    fireEvent.click(screen.getByText("admin.producers.slug_confirm.confirm"));
    await waitFor(() => expect(approveCalls()).toHaveLength(2));
    expect(approveCalls()[1]).toEqual([URL, undefined, { params: { slug: "sandra-perot", expected_status: ROW.status } }]);
    await waitFor(() => expect(screen.queryByTestId("slug-confirm-dialog")).not.toBeInTheDocument());
    expect(toastMock.success).toHaveBeenCalled();
  });

  it("refuses a Hebrew address in the dialog without sending it", async () => {
    await clickApprove();
    const input = await screen.findByTestId("slug-confirm-input");
    fireEvent.change(input, { target: { value: "סנדרה" } });
    fireEvent.click(screen.getByText("admin.producers.slug_confirm.confirm"));
    expect(await screen.findByText("admin.producers.consent_publish.slug_invalid")).toBeInTheDocument();
    expect(approveCalls()).toHaveLength(1);
  });

  it("cancel closes the dialog and approves nothing", async () => {
    await clickApprove();
    await screen.findByTestId("slug-confirm-input");
    fireEvent.click(screen.getByText("admin.common.cancel"));
    await waitFor(() => expect(screen.queryByTestId("slug-confirm-dialog")).not.toBeInTheDocument());
    expect(approveCalls()).toHaveLength(1);
  });

  it("a taken address reopens the dialog on the free variant the server offers", async () => {
    const TAKEN = {
      response: { status: 409, data: { detail: { code: "slug_taken", message: "תפוסה", suggested: "sandra-perot-amikam" } } },
    };
    apiMock.post.mockImplementation((url, _body, config) => {
      if (url !== URL) return Promise.resolve({ data: {} });
      if (!config?.params?.slug) return Promise.reject(SLUG_REQUIRED);
      return config.params.slug === "sandra-perot" ? Promise.reject(TAKEN) : Promise.resolve({ data: {} });
    });
    await clickApprove();
    fireEvent.change(await screen.findByTestId("slug-confirm-input"), { target: { value: "sandra-perot" } });
    fireEvent.click(screen.getByText("admin.producers.slug_confirm.confirm"));
    await waitFor(() => expect(screen.getByTestId("slug-confirm-input").value).toBe("sandra-perot-amikam"));
    expect(toastMock.error).toHaveBeenCalledWith("תפוסה");
    expect(toastMock.success).not.toHaveBeenCalled();
  });

  it.each([
    ["no network", { message: "Network Error" }],
    ["a server error", { response: { status: 500, data: {} } }],
    ["a sign-in that ended", { response: { status: 401, data: { detail: "אסימון לא תקין" } } }],
    ["an address the server refuses", { response: { status: 422, data: { detail: { code: "slug_not_latin", message: "אותיות באנגלית" } } } }],
  ])("MEH-4467: %s keeps the dialog and the address that was typed", async (_name, failure) => {
    apiMock.post.mockImplementation((url, _body, config) =>
      url !== URL ? Promise.resolve({ data: {} }) : Promise.reject(config?.params?.slug ? failure : SLUG_REQUIRED),
    );
    await clickApprove();
    fireEvent.change(await screen.findByTestId("slug-confirm-input"), { target: { value: "sandra-perot" } });
    fireEvent.click(screen.getByText("admin.producers.slug_confirm.confirm"));
    await waitFor(() => expect(toastMock.error).toHaveBeenCalled());
    expect(screen.getByTestId("slug-confirm-input").value).toBe("sandra-perot");
  });

  it("another refusal on the retry closes the address dialog", async () => {
    const PHONE = { response: { status: 422, data: { detail: "הטלפון לא אומת" } } };
    apiMock.post.mockImplementation((url, _body, config) =>
      url !== URL ? Promise.resolve({ data: {} }) : Promise.reject(config?.params?.slug ? PHONE : SLUG_REQUIRED),
    );
    await clickApprove();
    await screen.findByTestId("slug-confirm-input");
    fireEvent.click(screen.getByText("admin.producers.slug_confirm.confirm"));
    await waitFor(() => expect(screen.queryByTestId("slug-confirm-dialog")).not.toBeInTheDocument());
  });
});
